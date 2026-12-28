// Runs the real Minecraft server and takes orders on standard input, so a circuit can be stepped tick by tick and read back.
// Started by lab.js. Answers go to standard output, one order one answer, each ending in a line "ok" or "err <why>".
//   box x0 y0 z0 x1 y1 z1   the space a circuit stands in: emptied, and what "tick" watches
//   raw x y z state         puts a block there as it is: nothing round it notices
//   put x y z state         puts it there as /setblock does: its neighbours notice
//   wake                    every block in the box tells its neighbours once, from the bottom up, north to south, west to east
//   use x y z [how]         a right-click on a lever, button, repeater, comparator, door, trapdoor, fence gate or note block;
//                           with how, on what has several uses: "north" turns the item in the frame facing north, "north:stone" puts one in;
//                           a lectern: the page to turn to (the next, without), "take", or a book to put in and its pages, "written_book:15";
//                           a jukebox: the disc to put in (without: takes it out); a decorated pot: the item to put one more of in;
//                           a chiseled bookshelf: "2:book" puts one in slot 2, "2" takes it out; a shelf: "1:stone" changes what's in
//                           slot 1 for a stone, "1" for nothing (powered: the whole row for a hotbar with only that item, in its last place);
//                           a crafter: "3" shuts slot 3 or opens it again, when it's empty
//   tick n                  n game ticks, each answered by "t <i> <block ticks waiting>" and "c x y z state" for what changed
//   all                     "c x y z state" for every block that isn't air
//   frame x y z state items an item frame hung there, "item_frame[facing=north,rotation=3]" (or glow_item_frame), with "0:stone:1" or "-" in it;
//                           nothing hears of it. It's listed as if it were a block, "gone" after it when it has fallen
//   fill x y z items        what a container holds, set as it is (nothing hears of it): "slot:item:count,..." or "-" for nothing;
//                           "stick#2" is a stick named 2, "3:shut:1" a crafter's shut slot
//   sky time weather [slow] the time of day and "clear", "rain" or "thunder"; slow lets the weather come over five seconds, as in the game. After a
//                           box the game's own time is a multiple of 20, as daylight detectors look every 20 ticks of it
//   sun                     for every time of day "u <the sun's angle> <how much darker the sky is when clear> <in rain> <in thunder>"
//   "wake", "put", "use" and every tick also say what a sculk sensor could have heard: "g event x y z state who", the place in ten-thousandths of a block
//   seed n                  the level's random numbers start again from n before every tick: n, then n + 1... (droppers pick a slot by them)
//   Dropped items and experience are taken away after every put, use and tick: the simulator doesn't run them, and a hopper would take them in.
//   A container's line ends in what it holds, "{slot:item:count,...}" ("{}" when empty; a jukebox's with "*" after it while it plays,
//   a lectern's "{page:written_book:pages}", which is how it's filled too), a comparator's in its output, "=n";
//   a moving piston's in "~state~XYn": the block it carries, X e extending or r retracting, Y s the piston's own part or b a block, n halves done;
//   "tick" says a container or comparator changed when that did, even if its state didn't.
//   facts                   for every block in the registry: "b name", "p prop v1,v2..." per property (names alphabetical, values in the
//                           game's order), "d v,v..." its default, then "s v,v... conductor sturdy center rigid source air solid fluid analog instrument firm replace drops push shape" per state;
//                           then "i name n" for every item, n how many one slot holds, and "x is name what" for the kinds of items and blocks
//                           containers go by, "x songs name signal,ticks", "x compost name chance"
import com.mojang.brigadier.StringReader;
import java.io.*;
import java.lang.reflect.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import net.minecraft.commands.arguments.blocks.BlockStateParser;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.entity.decoration.ItemFrame;
import net.minecraft.world.level.block.*;
import net.minecraft.world.level.block.entity.*;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.minecraft.world.phys.AABB;

public class Lab {
  static final int RAW = Block.UPDATE_CLIENTS | Block.UPDATE_KNOWN_SHAPE | Block.UPDATE_SKIP_ALL_SIDEEFFECTS;
  static PrintStream out;
  static MinecraftServer server;
  static ServerLevel level;
  static Method tickServer, pollTask;
  static int[] box;
  static BlockState[] seen;
  static String[] seenMore;
  static Map<String, String> seenFrames = new HashMap<>();
  static long seed = Long.MIN_VALUE, steps;
  static boolean lit;       // a sky was set: light is worked out by the end of every tick, not whenever the light's own thread gets to it
  static boolean escaped;   // a piston pushed something out of the space: the next emptying has to look further

  public static void main(String[] args) throws Exception {
    out = new PrintStream(new FileOutputStream(FileDescriptor.out), false, "UTF-8");
    System.setOut(System.err);
    InputStream orders = System.in;
    System.setIn(new ByteArrayInputStream(new byte[0])); // or the server's console takes them
    net.minecraft.server.Main.main(new String[] { "nogui" });
    server = find();
    while (!server.isReady()) Thread.sleep(20);
    level = server.overworld();
    tickServer = MinecraftServer.class.getDeclaredMethod("tickServer", BooleanSupplier.class);
    tickServer.setAccessible(true);
    pollTask = MinecraftServer.class.getDeclaredMethod("pollTask");
    pollTask.setAccessible(true);
    Field ears = ServerLevel.class.getDeclaredField("gameEventDispatcher"); ears.setAccessible(true); ears.set(level, new Ears(level));
    // no random ticks: copper would weather now and then
    server.submit(() -> { server.tickRateManager().setFrozen(true); level.getGameRules().set(net.minecraft.world.level.gamerules.GameRules.RANDOM_TICK_SPEED, 0, server); }).join();
    out.println("ready " + net.minecraft.SharedConstants.getCurrentVersion().name()); out.flush();
    BufferedReader in = new BufferedReader(new InputStreamReader(orders, "UTF-8"));
    List<String> batch = new ArrayList<>();
    for (String line; (line = in.readLine()) != null; ) {
      if (line.isBlank()) continue;
      batch.add(line);
      if (in.ready()) continue;
      List<String> now = batch; batch = new ArrayList<>();
      server.submit(() -> {
        for (String l : now) {
          try { run(l.split(" ")); out.println("ok"); }
          catch (Throwable e) { out.println("err " + String.valueOf(e).replace('\n', ' ')); }
        }
      }).join();
      out.flush();
    }
    server.halt(true);
    System.exit(0);
  }

  // what a sculk sensor could hear, in the order the game sends it out
  static final List<String> noise = new ArrayList<>();
  static class Ears extends net.minecraft.world.level.gameevent.GameEventDispatcher {
    Ears(ServerLevel l) { super(l); }
    @Override public void post(net.minecraft.core.Holder<net.minecraft.world.level.gameevent.GameEvent> e, net.minecraft.world.phys.Vec3 at, net.minecraft.world.level.gameevent.GameEvent.Context c) {
      // dropped items aren't run, and nothing else here can be hurt
      if (c.sourceEntity() instanceof net.minecraft.world.entity.item.ItemEntity || e.is(net.minecraft.world.level.gameevent.GameEvent.ENTITY_DAMAGE)) return;
      if (box != null && e.is(net.minecraft.tags.GameEventTags.VIBRATIONS)) {
        BlockPos p = BlockPos.containing(at);
        if (p.getX() >= box[0] && p.getX() <= box[3] && p.getY() >= box[1] && p.getY() <= box[4] && p.getZ() >= box[2] && p.getZ() <= box[5])
          noise.add("g " + e.unwrapKey().get().identifier().getPath() + " " + fine(at.x) + " " + fine(at.y) + " " + fine(at.z) + " " + (c.affectedState() == null ? "-" : BlockStateParser.serialize(c.affectedState()))
            + " " + (c.sourceEntity() == null ? "-" : c.sourceEntity().getClass().getSimpleName()));
      }
      super.post(e, at, c);
    }
  }
  static void heard() { noise.forEach(out::println); noise.clear(); }

  // the server object is only held by its own thread
  static MinecraftServer find() throws Exception {
    for (int i = 0; i < 500; i++, Thread.sleep(20))
      for (Thread t : Thread.getAllStackTraces().keySet()) {
        if (!t.getName().equals("Server thread")) continue;
        Field h = Thread.class.getDeclaredField("holder"); h.setAccessible(true);
        Object holder = h.get(t);
        Field k = holder.getClass().getDeclaredField("task"); k.setAccessible(true);
        Object task = k.get(holder);
        if (task == null) continue;
        for (Field f : task.getClass().getDeclaredFields()) {
          f.setAccessible(true);
          Object v = f.get(task);
          if (v instanceof java.util.concurrent.atomic.AtomicReference<?> r) v = r.get();
          if (v instanceof MinecraftServer s) return s;
        }
      }
    throw new IllegalStateException("no server");
  }

  static BlockPos at(String[] a, int i) { return new BlockPos(Integer.parseInt(a[i]), Integer.parseInt(a[i + 1]), Integer.parseInt(a[i + 2])); }
  static BlockState state(String s) throws Exception { return BlockStateParser.parseForBlock(BuiltInRegistries.BLOCK, new StringReader(s), false).blockState(); }
  interface Cell { void go(BlockPos p, int i) throws Exception; }
  static void cells(Cell c) throws Exception {
    int i = 0;
    for (int y = box[1]; y <= box[4]; y++) for (int z = box[2]; z <= box[5]; z++) for (int x = box[0]; x <= box[3]; x++) c.go(new BlockPos(x, y, z), i++);
  }
  static void say(BlockPos p, BlockState s, String more) {
    out.println("c " + p.getX() + " " + p.getY() + " " + p.getZ() + " " + BlockStateParser.serialize(s) + (more == null ? "" : " " + more));
  }
  // what a container holds or what a comparator gives out, as a word after its state; null for other blocks
  static String more(BlockPos p) throws Exception {
    var be = level.getBlockEntity(p);
    if (be instanceof net.minecraft.world.level.block.entity.ComparatorBlockEntity c) return "=" + c.getOutputSignal();
    // a block a piston is moving: the block it will be, extending or retracting, the piston's own part or a block, and how far (0, 1, 2 halves)
    if (be instanceof net.minecraft.world.level.block.piston.PistonMovingBlockEntity m)
      return "~" + BlockStateParser.serialize(m.getMovedState()) + "~" + (m.isExtending() ? "e" : "r") + (m.isSourcePiston() ? "s" : "b") + Math.round(m.getProgress(1f) * 2);
    if (be instanceof LecternBlockEntity l) return "{" + (l.getBook().isEmpty() ? "" : l.getPage() + ":" + BuiltInRegistries.ITEM.getKey(l.getBook().getItem()).getPath() + ":" + pages(l)) + "}";
    if (!(be instanceof net.minecraft.world.Container box)) return null;
    StringBuilder b = new StringBuilder("{");
    for (int i = 0; i < box.getContainerSize(); i++) {
      var it = box.getItem(i);
      if (it.isEmpty()) continue;
      if (b.length() > 1) b.append(',');
      b.append(i).append(':').append(BuiltInRegistries.ITEM.getKey(it.getItem()).getPath()).append(name(it)).append(':').append(it.getCount());
    }
    b.append('}');
    if (be instanceof CrafterBlockEntity c) { StringBuilder shut = new StringBuilder(); for (int i = 0; i < 9; i++) if (c.isSlotDisabled(i)) shut.append(i); if (shut.length() > 0) b.append("shut").append(shut); }
    if (be instanceof ChiseledBookShelfBlockEntity c && c.getLastInteractedSlot() >= 0) b.append("last").append(c.getLastInteractedSlot());
    if (be instanceof JukeboxBlockEntity j && j.getSongPlayer().isPlaying()) b.append('*');
    return b.toString();
  }
  static String name(net.minecraft.world.item.ItemStack it) { var n = it.get(net.minecraft.core.component.DataComponents.CUSTOM_NAME); return n == null ? "" : "#" + n.getString(); }
  static Object field(Object o, String name) throws Exception { Field f = o.getClass().getDeclaredField(name); f.setAccessible(true); return f.get(o); }
  static void field(Object o, String name, Object v) throws Exception { Field f = o.getClass().getDeclaredField(name); f.setAccessible(true); f.set(o, v); }
  static int pages(LecternBlockEntity l) throws Exception { return (Integer) field(l, "pageCount"); }
  static net.minecraft.world.item.ItemStack book(String id, int pages) {
    var it = stack(id, 1);
    if (id.equals("written_book")) {
      var l = new ArrayList<net.minecraft.server.network.Filterable<net.minecraft.network.chat.Component>>();
      for (int i = 0; i < pages; i++) l.add(net.minecraft.server.network.Filterable.passThrough(net.minecraft.network.chat.Component.literal("p")));
      it.set(net.minecraft.core.component.DataComponents.WRITTEN_BOOK_CONTENT, new net.minecraft.world.item.component.WrittenBookContent(net.minecraft.server.network.Filterable.passThrough("t"), "a", 0, l, true));
    } else if (id.equals("writable_book")) {
      var l = new ArrayList<net.minecraft.server.network.Filterable<String>>();
      for (int i = 0; i < pages; i++) l.add(net.minecraft.server.network.Filterable.passThrough("p"));
      it.set(net.minecraft.core.component.DataComponents.WRITABLE_BOOK_CONTENT, new net.minecraft.world.item.component.WritableBookContent(l));
    }
    return it;
  }
  // item frames are entities; they're told apart by where they hang and which way they face
  static List<ItemFrame> frames(BoundingBox b) { return level.getEntitiesOfClass(ItemFrame.class, AABB.of(b), e -> true); }
  static Map<String, String> frames() {
    Map<String, String> m = new TreeMap<>();
    for (ItemFrame f : frames(new BoundingBox(box[0], box[1], box[2], box[3], box[4], box[5]))) {
      var p = f.getPos(); var it = f.getItem();
      m.put(p.getX() + " " + p.getY() + " " + p.getZ() + " " + BuiltInRegistries.ENTITY_TYPE.getKey(f.getType()).getPath() + "[facing=" + f.getDirection().getName(),
        ",rotation=" + f.getRotation() + "] " + (it.isEmpty() ? "{}" : "{0:" + BuiltInRegistries.ITEM.getKey(it.getItem()).getPath() + ":" + it.getCount() + "}"));
    }
    return m;
  }
  // the blocks in the air, where they are and how fast they go, in ten thousandths
  static long fine(double v) { return Math.round(v * 1e4); }
  static void falling() {
    BoundingBox b = new BoundingBox(box[0], box[1], box[2], box[3], box[4], box[5]);
    for (var e : level.getEntitiesOfClass(net.minecraft.world.entity.item.FallingBlockEntity.class, AABB.of(b), e -> true)) {
      var v = e.getDeltaMovement();
      out.println("f " + BlockStateParser.serialize(e.getBlockState()) + " " + fine(e.getX()) + " " + fine(e.getY()) + " " + fine(e.getZ()) + " " + fine(v.x) + " " + fine(v.y) + " " + fine(v.z));
    }
  }
  static ItemFrame frame(BlockPos p, String facing) {
    ItemFrame got = null;
    for (ItemFrame f : frames(new BoundingBox(p))) if (f.getPos().equals(p) && f.getDirection().getName().equals(facing)) got = f;
    if (got == null) throw new IllegalArgumentException("can't use: no frame facing " + facing + " at " + p.toShortString());
    return got;
  }
  static net.minecraft.world.item.ItemStack stack(String id, int n) {
    // "stick#2": a stick named 2
    String[] a = id.split("#");
    var item = BuiltInRegistries.ITEM.get(net.minecraft.resources.Identifier.withDefaultNamespace(a[0]));
    if (item.isEmpty()) throw new IllegalArgumentException("unknown item " + id);
    var it = new net.minecraft.world.item.ItemStack(item.get().value(), n);
    if (a.length > 1) it.set(net.minecraft.core.component.DataComponents.CUSTOM_NAME, net.minecraft.network.chat.Component.literal(a[1]));
    return it;
  }
  static void hang(BlockPos p, String s, String what) throws Exception {
    var m = java.util.regex.Pattern.compile("(?:minecraft:)?(glow_)?item_frame\\[([^\\]]*)\\]").matcher(s);
    if (!m.matches()) throw new IllegalArgumentException("can't read the frame " + s);
    String facing = "north"; int turn = 0;
    for (String kv : m.group(2).split(",")) if (kv.startsWith("facing=")) facing = kv.substring(7); else if (kv.startsWith("rotation=")) turn = Integer.parseInt(kv.substring(9));
    var d = net.minecraft.core.Direction.byName(facing);
    if (d == null) throw new IllegalArgumentException("unknown direction " + facing);
    ItemFrame f = m.group(1) == null ? new ItemFrame(level, p, d) : new net.minecraft.world.entity.decoration.GlowItemFrame(level, p, d);
    Method r = ItemFrame.class.getDeclaredMethod("setRotation", int.class, boolean.class); r.setAccessible(true); r.invoke(f, turn, false);
    level.addFreshEntity(f);
    fillFrame(f, what);
  }
  static void fillFrame(ItemFrame f, String what) {
    if (what.equals("-")) { f.setItem(net.minecraft.world.item.ItemStack.EMPTY, false); return; }
    String[] a = what.split(":");
    f.setItem(stack(a[1], 1), false);
  }
  // the container's own list, read and written without anything hearing of it
  @SuppressWarnings("unchecked")
  static List<net.minecraft.world.item.ItemStack> items(Object be) throws Exception {
    for (Class<?> c = be.getClass(); c != null; c = c.getSuperclass())
      try { Method m = c.getDeclaredMethod("getItems"); m.setAccessible(true); return (List<net.minecraft.world.item.ItemStack>) m.invoke(be); }
      catch (NoSuchMethodException e) { }
    throw new IllegalStateException("no items in " + be);
  }
  static void fill(BlockPos p, String what) throws Exception {
    var be = level.getBlockEntity(p);
    if (be instanceof LecternBlockEntity l) {
      String[] a = what.equals("-") ? null : what.split(":");
      field(l, "book", a == null ? net.minecraft.world.item.ItemStack.EMPTY : book(a[1], Integer.parseInt(a[2])));
      field(l, "pageCount", a == null ? 0 : Integer.parseInt(a[2])); field(l, "page", a == null ? 0 : Integer.parseInt(a[0]));
      return;
    }
    if (be instanceof JukeboxBlockEntity j) { field(j, "item", what.equals("-") ? net.minecraft.world.item.ItemStack.EMPTY : stack(what.split(":")[1], 1)); return; }
    if (be instanceof DecoratedPotBlockEntity j) { String[] a = what.split(":"); j.setTheItem(what.equals("-") ? net.minecraft.world.item.ItemStack.EMPTY : stack(a[1], Integer.parseInt(a[2]))); return; }
    if (!(be instanceof net.minecraft.world.Container)) throw new IllegalArgumentException("no container at " + p.toShortString());
    List<net.minecraft.world.item.ItemStack> items = items(be);
    for (int i = 0; i < items.size(); i++) items.set(i, net.minecraft.world.item.ItemStack.EMPTY);
    if (what.equals("-")) return;
    for (String part : what.split(",")) {
      String[] a = part.split(":");
      if (be instanceof CrafterBlockEntity c && a[1].equals("shut")) { ((net.minecraft.world.inventory.ContainerData) field(c, "containerData")).set(Integer.parseInt(a[0]), 1); continue; }
      var it = stack(a[1], Integer.parseInt(a[2]));
      int slot = Integer.parseInt(a[0]);
      if (slot < 0 || slot >= items.size()) throw new IllegalArgumentException("no slot " + slot);
      items.set(slot, it);
    }
    // a furnace's cooking starts as when things are put in by hand; without this it would be done in one tick
    if (be instanceof net.minecraft.world.level.block.entity.AbstractFurnaceBlockEntity) {
      Class<?> c = net.minecraft.world.level.block.entity.AbstractFurnaceBlockEntity.class;
      Method time = c.getDeclaredMethod("getTotalCookTime", net.minecraft.server.level.ServerLevel.class, c); time.setAccessible(true);
      for (var e : java.util.Map.of("cookingTotalTime", (Integer) time.invoke(null, level, be), "cookingTimer", 0).entrySet()) { Field f = c.getDeclaredField(e.getKey()); f.setAccessible(true); f.setInt(be, e.getValue()); }
    }
  }

  static void run(String[] a) throws Exception {
    switch (a[0]) {
      case "box" -> {
        if (box != null) empty();
        box = new int[6]; for (int i = 0; i < 6; i++) box[i] = Integer.parseInt(a[i + 1]);
        for (int x = (box[0] >> 4) - 1; x <= (box[3] >> 4) + 1; x++) for (int z = (box[2] >> 4) - 1; z <= (box[5] >> 4) + 1; z++) level.setChunkForced(x, z, true);
        // a forced chunk's block ticks only run once its entities are read in, which ends in a task for this
        // thread: we are inside one, so those tasks have to be run by hand
        for (int i = 0; i < 400 && !ticking(); i++) { step(); while ((Boolean) pollTask.invoke(server)) { } if (i > 8) Thread.sleep(2); }
        if (!ticking()) throw new IllegalStateException("the chunks never started ticking");
        step(); step();
        empty();
        steps = 0; lit = false; noise.clear();
        var data = (net.minecraft.world.level.storage.ServerLevelData) level.getLevelData();
        data.setGameTime((level.getGameTime() + 19) / 20 * 20);
        // torch burnout remembers recent toggles in a static map that outlives the circuit before
        Field f = RedstoneTorchBlock.class.getDeclaredField("RECENT_TOGGLES"); f.setAccessible(true);
        ((Map<?, ?>) f.get(null)).clear();
      }
      case "facts" -> facts();
      case "fill" -> fill(at(a, 1), a[4]);
      case "frame" -> hang(at(a, 1), a[4], a[5]);
      case "sky" -> { lit = true; sky(Long.parseLong(a[1]), a[2], a.length > 3); light(); }
      case "sun" -> sun();
      case "seed" -> seed = Long.parseLong(a[1]);
      case "raw" -> level.setBlock(at(a, 1), state(a[4]), RAW);
      case "put" -> { level.setBlock(at(a, 1), state(a[4]), Block.UPDATE_ALL); noDrops(); watch(); heard(); }
      case "wake" -> { cells((p, i) -> { BlockState s = level.getBlockState(p); if (!s.isAir()) level.updateNeighborsAt(p, s.getBlock()); }); heard(); }
      case "use" -> { use(at(a, 1), a.length > 4 ? a[4] : null); noDrops(); watch(); heard(); }
      case "all" -> {
        cells((p, i) -> { BlockState s = level.getBlockState(p); seen[i] = s; seenMore[i] = s.isAir() ? null : more(p); if (!s.isAir()) say(p, s, seenMore[i]); });
        seenFrames = frames();
        seenFrames.forEach((k, v) -> out.println("c " + k + v));
      }
      case "tick" -> {
        int n = Integer.parseInt(a[1]);
        for (int t = 1; t <= n; t++) {
          if (seed != Long.MIN_VALUE) level.getRandom().setSeed(seed + steps);
          steps++;
          step();
          noDrops(); watch();
          out.println("t " + t + " " + level.getBlockTicks().count());
          heard();
          cells((p, i) -> {
            BlockState s = level.getBlockState(p); String m = s.isAir() ? null : more(p);
            if (s != seen[i] || !Objects.equals(m, seenMore[i])) { seen[i] = s; seenMore[i] = m; say(p, s, m); }
          });
          Map<String, String> now = frames();
          now.forEach((k, v) -> { if (!v.equals(seenFrames.get(k))) out.println("c " + k + v); });
          seenFrames.forEach((k, v) -> { if (!now.containsKey(k)) out.println("c " + k + "] gone"); });
          seenFrames = now;
          falling();
        }
      }
      default -> throw new IllegalArgumentException("unknown order " + a[0]);
    }
  }

  static boolean ticking() {
    for (int x = box[0] >> 4; x <= box[3] >> 4; x++) for (int z = box[2] >> 4; z <= box[5] >> 4; z++)
      if (!level.isPositionTickingWithEntitiesLoaded(net.minecraft.world.level.ChunkPos.pack(x, z)) || !level.areEntitiesActuallyLoadedAndTicking(new net.minecraft.world.level.ChunkPos(x, z))) return false;
    return true;
  }

  static void clock(long time) { var c = server.clockManager(); c.setTotalTicks(server.registryAccess().lookupOrThrow(net.minecraft.core.registries.Registries.WORLD_CLOCK).getOrThrow(net.minecraft.world.clock.WorldClocks.OVERWORLD), time); }
  static void sky(long time, String weather, boolean slow) throws Exception {
    clock(time);
    level.getGameRules().set(net.minecraft.world.level.gamerules.GameRules.ADVANCE_WEATHER, false, server);
    var w = level.getWeatherData(); w.setRaining(!weather.equals("clear")); w.setThundering(weather.equals("thunder"));
    if (!slow) { level.setRainLevel(w.isRaining() ? 1 : 0); level.setThunderLevel(w.isThundering() ? 1 : 0); level.updateSkyBrightness(); }
  }
  static void sun() throws Exception {
    for (int t = 0; t < 24000; t++) {
      StringBuilder b = new StringBuilder();
      for (String w : new String[] { "clear", "rain", "thunder" }) { sky(t, w, false); b.append(" ").append(level.getSkyDarken()); }
      out.println("u " + level.environmentAttributes().getValue(net.minecraft.world.attribute.EnvironmentAttributes.SUN_ANGLE, BlockPos.ZERO) + b);
    }
    sky(6000, "clear", false);
  }
  static void light() throws Exception {
    if (!lit) return;
    var engine = (net.minecraft.server.level.ThreadedLevelLightEngine) level.getLightEngine();
    var done = engine.waitForPendingTasks(box[0] >> 4, box[2] >> 4);
    while (!done.isDone() || engine.hasLightWork()) { engine.tryScheduleUpdate(); Thread.sleep(0, 20000); }
  }

  static void step() throws Exception {
    light();
    server.tickRateManager().setFrozenTicksToRun(1);
    long was = level.getGameTime();
    tickServer.invoke(server, (BooleanSupplier) () -> true);
    if (level.getGameTime() != was + 1) throw new IllegalStateException("the game went on " + (level.getGameTime() - was) + " ticks, not 1");
  }

  static void noDrops() {
    BoundingBox b = new BoundingBox(box[0], box[1], box[2], box[3], box[4], box[5]);
    for (var e : level.getEntitiesOfClass(net.minecraft.world.entity.item.ItemEntity.class, AABB.of(b).inflate(8), e -> true)) e.discard();
    for (var e : level.getEntitiesOfClass(net.minecraft.world.entity.ExperienceOrb.class, AABB.of(b).inflate(8), e -> true)) e.discard();
  }

  // is there a block in the layer n cells outside the space; with clear, they're taken away
  static boolean layer(int n, boolean clear) {
    boolean any = false; BlockState air = Blocks.AIR.defaultBlockState();
    int x0 = box[0] - n, y0 = Math.max(box[1] - n, level.getMinY()), z0 = box[2] - n, x1 = box[3] + n, y1 = Math.min(box[4] + n, level.getMaxY()), z1 = box[5] + n;
    for (int y = y0; y <= y1; y++) for (int z = z0; z <= z1; z++) for (int x = x0; x <= x1; x++) {
      if (x != x0 && x != x1 && z != z0 && z != z1 && y != box[1] - n && y != box[4] + n) { x = x1 - 1; continue; }
      BlockPos p = new BlockPos(x, y, z);
      if (level.getBlockState(p).isAir()) continue;
      any = true;
      if (clear) level.setBlock(p, air, RAW);
    }
    return any;
  }
  static void watch() { if (!escaped && layer(1, false)) escaped = true; }
  static void empty() throws Exception {
    int far = 1;
    if (escaped) { for (int quiet = 0; quiet < 14 && far < 64; far++) quiet = layer(far, true) ? 0 : quiet + 1; escaped = false; }
    BoundingBox b = new BoundingBox(box[0] - far, box[1] - far, box[2] - far, box[3] + far, box[4] + far, box[5] + far);
    BlockState air = Blocks.AIR.defaultBlockState();
    cells((p, i) -> level.setBlock(p, air, RAW));
    level.getBlockTicks().clearArea(b);
    level.getFluidTicks().clearArea(b);
    level.clearBlockEvents(b);
    for (var e : level.getEntities((net.minecraft.world.entity.Entity) null, AABB.of(b).inflate(8), e -> true)) e.discard();
    seen = new BlockState[(box[3] - box[0] + 1) * (box[4] - box[1] + 1) * (box[5] - box[2] + 1)];
    seenMore = new String[seen.length];
    Arrays.fill(seen, air);
    seenFrames = new HashMap<>();
  }

  // a sound the game makes in the part of a click that needs its player
  static void hear(String what, BlockPos p, BlockState s) throws Exception {
    level.gameEvent((net.minecraft.core.Holder<net.minecraft.world.level.gameevent.GameEvent>) net.minecraft.world.level.gameevent.GameEvent.class.getField(what).get(null), p, new net.minecraft.world.level.gameevent.GameEvent.Context(null, s));
  }
  // what the game does on a right-click, less the player
  static void use(BlockPos p, String how) throws Exception {
    if (how != null && how.matches("(down|up|north|south|west|east)(:.*)?")) {
      String[] a = how.split(":"); ItemFrame f = frame(p, a[0]); boolean has = !f.getItem().isEmpty();
      if (has) f.setRotation(f.getRotation() + 1); else if (a.length > 1) f.setItem(stack(a[1], 1)); else return;
      f.gameEvent(net.minecraft.world.level.gameevent.GameEvent.BLOCK_CHANGE);
      return;
    }
    BlockState s = level.getBlockState(p);
    Block b = s.getBlock();
    if (b instanceof DaylightDetectorBlock) {
      light();
      BlockState t = s.cycle(DaylightDetectorBlock.INVERTED); level.setBlock(p, t, 2); hear("BLOCK_CHANGE", p, t);
      Method m = DaylightDetectorBlock.class.getDeclaredMethod("updateSignalStrength", BlockState.class, net.minecraft.world.level.Level.class, BlockPos.class); m.setAccessible(true); m.invoke(null, t, level, p);
      return;
    }
    if (b == Blocks.IRON_DOOR || b == Blocks.IRON_TRAPDOOR) throw new IllegalArgumentException("can't use " + BlockStateParser.serialize(s));
    if (b instanceof LeverBlock l) l.pull(s, level, p, null);
    else if (b instanceof ButtonBlock k) { if (!s.getValue(BlockStateProperties.POWERED)) k.press(s, level, p, null); }
    else if (b instanceof RepeaterBlock) level.setBlock(p, s.cycle(BlockStateProperties.DELAY), 3);
    else if (b instanceof ComparatorBlock) {
      s = s.cycle(BlockStateProperties.MODE_COMPARATOR);
      level.setBlock(p, s, 2);
      Method m = ComparatorBlock.class.getDeclaredMethod("refreshOutputState", net.minecraft.world.level.Level.class, BlockPos.class, BlockState.class);
      m.setAccessible(true); m.invoke(b, level, p, s);
    }
    else if (b instanceof DoorBlock d) { if (d.type().canOpenByHand()) d.setOpen(null, level, s, p, !d.isOpen(s)); }
    else if (b instanceof TrapDoorBlock) {
      Method m = TrapDoorBlock.class.getDeclaredMethod("getType"); m.setAccessible(true);
      if (((net.minecraft.world.level.block.state.properties.BlockSetType) m.invoke(b)).canOpenByHand()) {
        Method t = TrapDoorBlock.class.getDeclaredMethod("toggle", BlockState.class, net.minecraft.world.level.Level.class, BlockPos.class, net.minecraft.world.entity.player.Player.class);
        t.setAccessible(true); t.invoke(b, s, level, p, null);
      }
    }
    // a player turns an opening gate to face away from them; this one is used from the side it faces, so it keeps its facing
    else if (b instanceof FenceGateBlock) { level.setBlock(p, s.cycle(BlockStateProperties.OPEN), 10); hear(s.getValue(BlockStateProperties.OPEN) ? "BLOCK_CLOSE" : "BLOCK_OPEN", p, null); }
    else if (b instanceof NoteBlock) {
      s = s.cycle(BlockStateProperties.NOTE);
      level.setBlock(p, s, 3);
      Method m = NoteBlock.class.getDeclaredMethod("playNote", net.minecraft.world.entity.Entity.class, BlockState.class, net.minecraft.world.level.Level.class, BlockPos.class);
      m.setAccessible(true); m.invoke(b, null, s, level, p);
    }
    else if (b instanceof TargetBlock) {   // an arrow in its middle
      if (level.getBlockTicks().hasScheduledTick(p, b)) return;
      Method m = TargetBlock.class.getDeclaredMethod("setOutputPower", net.minecraft.world.level.LevelAccessor.class, BlockState.class, int.class, BlockPos.class, int.class);
      m.setAccessible(true); m.invoke(null, level, s, 15, p, 20); hear("PROJECTILE_LAND", p, level.getBlockState(p));
    }
    // somebody passes through: an entity that isn't in the world, so the string finds nobody when it looks again
    else if (b instanceof net.minecraft.world.level.block.TripWireBlock) {
      if (s.getValue(BlockStateProperties.POWERED) || level.getBlockTicks().hasScheduledTick(p, b)) return;
      Method m = b.getClass().getDeclaredMethod("checkPressed", net.minecraft.world.level.Level.class, BlockPos.class, java.util.List.class);
      m.setAccessible(true); m.invoke(b, level, p, java.util.List.of(new net.minecraft.world.entity.decoration.ArmorStand(level, 0, 0, 0)));
    }
    else if (b instanceof LecternBlock) {
      var l = (LecternBlockEntity) level.getBlockEntity(p); boolean has = s.getValue(LecternBlock.HAS_BOOK);
      if (how != null && how.contains(":")) { String[] a = how.split(":"); if (!has) LecternBlock.tryPlaceBook(null, level, p, s, book(a[0], Integer.parseInt(a[1]))); }
      else if (!has) return;
      else if ("take".equals(how)) { var c = (net.minecraft.world.Container) field(l, "bookAccess"); c.removeItemNoUpdate(0); c.setChanged(); }
      else ((net.minecraft.world.inventory.ContainerData) field(l, "dataAccess")).set(0, how == null ? l.getPage() + 1 : Integer.parseInt(how));
    }
    else if (b instanceof JukeboxBlock) {
      var j = (JukeboxBlockEntity) level.getBlockEntity(p);
      if (how == null) { if (s.getValue(JukeboxBlock.HAS_RECORD)) j.popOutTheItem(); }
      else if (!s.getValue(JukeboxBlock.HAS_RECORD)) { var it = stack(how, 1); if (net.minecraft.world.item.JukeboxSong.fromStack(it).isPresent()) j.setTheItem(it); }
    }
    else if (b instanceof ChiseledBookShelfBlock) {
      var c = (ChiseledBookShelfBlockEntity) level.getBlockEntity(p); String[] a = how.split(":"); int i = Integer.parseInt(a[0]); boolean has = s.getValue(ChiseledBookShelfBlock.SLOT_OCCUPIED_PROPERTIES.get(i));
      if (a.length > 1) { var it = stack(a[1], 1); if (!has && it.is(net.minecraft.tags.ItemTags.BOOKSHELF_BOOKS)) c.setItem(i, it); } else if (has) c.removeItem(i, 1);
    }
    else if (b instanceof ShelfBlock k) {
      String[] a = how.split(":"); int i = Integer.parseInt(a[0]); var it = a.length > 1 ? stack(a[1], 1) : net.minecraft.world.item.ItemStack.EMPTY;
      if (!s.getValue(ShelfBlock.POWERED)) { var c = (ShelfBlockEntity) level.getBlockEntity(p); c.swapItemNoUpdate(i, it); c.setChanged(net.minecraft.world.level.gameevent.GameEvent.ITEM_INTERACT_FINISH); }
      else {   // the whole row with a hotbar that has only the item, in its last place
        var row = k.getAllBlocksConnectedTo(level, p);
        for (int n = 0; n < row.size(); n++) {
          var c = (ShelfBlockEntity) level.getBlockEntity(row.get(n));
          for (int j = 0; j < 3; j++) c.swapItemNoUpdate(j, n == row.size() - 1 && j == 2 ? it : net.minecraft.world.item.ItemStack.EMPTY);
          c.setChanged(net.minecraft.world.level.gameevent.GameEvent.ENTITY_INTERACT);
        }
      }
    }
    else if (b instanceof DecoratedPotBlock) {
      var c = (DecoratedPotBlockEntity) level.getBlockEntity(p); if (how == null) return;
      var it = stack(how, 1); var in = c.getTheItem();
      if (in.isEmpty()) c.setTheItem(it); else if (net.minecraft.world.item.ItemStack.isSameItemSameComponents(in, it) && in.getCount() < in.getMaxStackSize()) in.grow(1); else return;
      c.setChanged(); hear("BLOCK_CHANGE", p, null);
    }
    else if (b instanceof CrafterBlock) { var c = (CrafterBlockEntity) level.getBlockEntity(p); int i = Integer.parseInt(how); c.setSlotState(i, c.isSlotDisabled(i)); }
    else throw new IllegalArgumentException("can't use " + BlockStateParser.serialize(s));
  }

  static <T extends Comparable<T>> String val(net.minecraft.world.level.block.state.properties.Property<T> q, BlockState s) { return q.getName(s.getValue(q)); }
  static String vals(List<net.minecraft.world.level.block.state.properties.Property<?>> ps, BlockState s) {
    StringBuilder b = new StringBuilder(); for (var q : ps) { if (b.length() > 0) b.append(','); b.append(val(q, s)); } return b.length() == 0 ? "-" : b.toString();
  }
  static <T extends Comparable<T>> String all(net.minecraft.world.level.block.state.properties.Property<T> q) {
    StringBuilder b = new StringBuilder(); for (T v : q.getPossibleValues()) { if (b.length() > 0) b.append(','); b.append(q.getName(v)); } return b.toString();
  }
  // how many stacks a block drops when a change breaks it (no tool, no one breaking it): each takes five of the level's random
  // numbers as it's thrown out; -1 when that isn't one number (loot by chance, or a table that needs its block entity)
  static int drops(BlockState s) {
    BlockPos p = new BlockPos(0, 64, 0);
    try {
      int a = Block.getDrops(s, level, p, null, null, net.minecraft.world.item.ItemStack.EMPTY).size(), b = Block.getDrops(s, level, p, null, null, net.minecraft.world.item.ItemStack.EMPTY).size();
      return a == b ? a : -1;
    } catch (Exception e) { return -1; }
  }
  // the boxes things bump into, in sixteenths of a block: every different shape once, by number
  static final Map<String, Integer> shapes = new LinkedHashMap<>();
  static int shape(BlockState s) {
    StringBuilder b = new StringBuilder();
    for (AABB a : s.getCollisionShape(net.minecraft.world.level.EmptyBlockGetter.INSTANCE, BlockPos.ZERO).toAabbs()) {
      if (b.length() > 0) b.append(';');
      double[] v = { a.minX, a.minY, a.minZ, a.maxX, a.maxY, a.maxZ };
      for (int i = 0; i < 6; i++) b.append(i > 0 ? "," : "").append(Math.round(v[i] * 16e4) / 1e4);
    }
    return shapes.computeIfAbsent(b.length() == 0 ? "-" : b.toString(), k -> shapes.size());
  }
  // what a block that isn't a whole one keeps the light from passing, side by side in the game's order, each as the rectangles it covers
  static final Map<String, Integer> veils = new LinkedHashMap<>();
  static int veil(BlockState s) {
    if (!s.canOcclude() || !s.useShapeForLightOcclusion()) return 0;
    StringBuilder b = new StringBuilder(); boolean any = false;
    for (var d : net.minecraft.core.Direction.values()) {
      StringBuilder f = new StringBuilder();
      for (AABB q : s.getFaceOcclusionShape(d).toAabbs()) {
        double[] v = d.getAxis() == net.minecraft.core.Direction.Axis.Y ? new double[] { q.minX, q.minZ, q.maxX, q.maxZ } : d.getAxis() == net.minecraft.core.Direction.Axis.Z ? new double[] { q.minX, q.minY, q.maxX, q.maxY } : new double[] { q.minZ, q.minY, q.maxZ, q.maxY };
        if (f.length() > 0) f.append("|");
        for (int i = 0; i < 4; i++) { if (v[i] * 16 != Math.rint(v[i] * 16)) throw new IllegalStateException("odd face on " + s); f.append(i > 0 ? "," : "").append((int) (v[i] * 16)); }
        any = true;
      }
      b.append(b.length() > 0 || d.ordinal() > 0 ? ";" : "").append(f);
    }
    if (!any) return 0;
    return veils.computeIfAbsent(b.toString(), k -> veils.size() + 1);
  }
  static void facts() throws Exception {
    var g = net.minecraft.world.level.EmptyBlockGetter.INSTANCE; BlockPos o = BlockPos.ZERO;
    for (Block b : BuiltInRegistries.BLOCK) {
      out.println("b " + BuiltInRegistries.BLOCK.getKey(b).getPath());
      List<net.minecraft.world.level.block.state.properties.Property<?>> ps = new ArrayList<>(b.getStateDefinition().getProperties());
      ps.sort(Comparator.comparing(net.minecraft.world.level.block.state.properties.Property::getName));
      for (var q : ps) out.println("p " + q.getName() + " " + all(q));
      out.println("d " + vals(ps, b.defaultBlockState()));
      for (BlockState s : b.getStateDefinition().getPossibleStates()) {
        int[] m = new int[3]; SupportType[] t = { SupportType.FULL, SupportType.CENTER, SupportType.RIGID };
        for (var d : net.minecraft.core.Direction.values()) for (int k = 0; k < 3; k++) if (s.isFaceSturdy(g, o, d, t[k])) m[k] |= 1 << d.ordinal();
        out.println("s " + vals(ps, s) + " " + (s.isRedstoneConductor(g, o) ? 1 : 0) + " " + m[0] + " " + m[1] + " " + m[2] + " " + (s.isSignalSource() ? 1 : 0)
          + " " + (s.isAir() ? 1 : 0) + " " + (s.isSolidRender() ? 1 : 0) + " " + (s.getFluidState().isEmpty() ? 0 : 1)
          + " " + (s.hasAnalogOutputSignal() ? 1 : 0) + " " + s.instrument().getSerializedName() + " " + (s.isSolid() ? 1 : 0) + " " + (s.canBeReplaced() ? 1 : 0) + " " + drops(s)
          + " " + (s.getPistonPushReaction().ordinal() + (s.getDestroySpeed(g, o) == -1f ? 8 : 0) + (s.hasBlockEntity() ? 16 : 0)) + " " + shape(s) + " " + (s.getLightDampening() + 16 * veil(s)));
      }
    }
    for (Block b : BuiltInRegistries.BLOCK) {
      String name = BuiltInRegistries.BLOCK.getKey(b).getPath(); BlockState s = b.defaultBlockState();
      if (s.is(net.minecraft.tags.BlockTags.JUKEBOX_CONTAINERS)) out.println("x is " + name + " jukebox_containers");
      if (s.is(net.minecraft.tags.BlockTags.WOODEN_SHELVES)) out.println("x is " + name + " wooden_shelves");
      if (s.is(net.minecraft.tags.BlockTags.WALL_POST_OVERRIDE)) out.println("x is " + name + " wall_post_override");
      if (s.is(net.minecraft.tags.BlockTags.WALL_SIDE_SHAPE_OVERRIDE)) out.println("x is " + name + " wall_side_shape_override");
    }
    veils.forEach((k, i) -> out.println("v " + i + " " + k));
    shapes.forEach((k, i) -> out.println("h " + i + " " + k));
    Set<String> listed = new HashSet<>();
    for (var item : BuiltInRegistries.ITEM) {
      var st = new net.minecraft.world.item.ItemStack(item);
      int n = st.getMaxStackSize();
      // what a dispenser does with it: the behaviour list it names, by its key, "-" for none
      var h = st.get(net.minecraft.core.component.DataComponents.DISPENSE_BEHAVIOR);
      String b = h == null ? "-" : h.unwrapKey().map(k -> k.identifier().getPath()).orElse("?");
      out.println("i " + BuiltInRegistries.ITEM.getKey(item).getPath() + " " + n + " " + b);
      if (h != null && listed.add(b)) {
        StringBuilder t = new StringBuilder();
        for (var d : h.value()) t.append(t.length() > 0 ? "," : "").append(BuiltInRegistries.DISPENSE_BEHAVIOR_TYPE.getKey(d.codec()).getPath());
        out.println("l " + b + " " + t);
      }
      String name = BuiltInRegistries.ITEM.getKey(item).getPath();
      var song = net.minecraft.world.item.JukeboxSong.fromStack(st);
      if (song.isPresent()) out.println("x songs " + name + " " + song.get().value().comparatorOutput() + "," + song.get().value().lengthInTicks());
      var rot = st.get(net.minecraft.core.component.DataComponents.COMPOSTABLE);
      if (rot != null) out.println("x compost " + name + " " + (rot.layers() instanceof net.minecraft.world.level.storage.loot.providers.number.ints.ResolvableInt.Reference f ? f.key().identifier().getPath().replaceAll(".*/", "") : "?"));
      if (st.has(net.minecraft.core.component.DataComponents.COOKING_FUEL)) out.println("x is " + name + " cooking_fuel");
      if (st.has(net.minecraft.core.component.DataComponents.BREWING_FUEL)) out.println("x is " + name + " brewing_fuel");
      var recipes = level.recipeAccess();
      if (recipes.propertySet(net.minecraft.world.item.crafting.RecipePropertySet.BREWING_REAGENTS).test(st)) out.println("x is " + name + " brewing_reagents");
      cooking(name, st, "furnace", Blocks.FURNACE, net.minecraft.world.item.crafting.RecipeType.SMELTING);
      cooking(name, st, "blast_furnace", Blocks.BLAST_FURNACE, net.minecraft.world.item.crafting.RecipeType.BLASTING);
      cooking(name, st, "smoker", Blocks.SMOKER, net.minecraft.world.item.crafting.RecipeType.SMOKING);
      if (net.minecraft.world.item.crafting.PotionIngredient.isPotionInput(st, recipes)) out.println("x is " + name + " potion_inputs");
      if (st.is(net.minecraft.tags.ItemTags.LECTERN_BOOKS)) out.println("x is " + name + " lectern_books");
      if (st.is(net.minecraft.tags.ItemTags.BOOKSHELF_BOOKS)) out.println("x is " + name + " bookshelf_books");
      if (st.is(net.minecraft.tags.ItemTags.FURNACE_FUEL_BOTTOM_TAKEABLE)) out.println("x is " + name + " furnace_fuel_bottom_takeable");
    }
  }

  // what a furnace of one kind makes of an item, how long that takes and the experience it leaves; how long the item burns in it,
  // how many times faster that cooks, and what's left of it
  static <T extends net.minecraft.world.item.crafting.AbstractCookingRecipe> void cooking(String name, net.minecraft.world.item.ItemStack st, String kind, Block b, net.minecraft.world.item.crafting.RecipeType<T> type) throws Exception {
    var in = new net.minecraft.world.item.crafting.SingleRecipeInput(st);
    var found = level.recipeAccess().getRecipeFor(type, in, level);
    if (found.isPresent()) {
      var r = found.get().value(); var made = r.assemble(in);
      if (!made.getComponentsPatch().isEmpty()) throw new IllegalStateException(kind + " makes something out of the ordinary of " + name);
      out.println("x " + kind + "_makes " + name + " " + BuiltInRegistries.ITEM.getKey(made.getItem()).getPath() + ":" + made.getCount() + ":" + r.cookingTime() + ":" + r.experience());
    }
    var be = ((net.minecraft.world.level.block.EntityBlock) b).newBlockEntity(new BlockPos(0, 100, 0), b.defaultBlockState()); be.setLevel(level);
    Class<?> c = net.minecraft.world.level.block.entity.AbstractFurnaceBlockEntity.class;
    Method burn = c.getDeclaredMethod("getBurnDuration", net.minecraft.server.level.ServerLevel.class, net.minecraft.world.item.ItemStack.class), speed = c.getDeclaredMethod("getSpeedMultiplier", net.minecraft.server.level.ServerLevel.class, net.minecraft.world.item.ItemStack.class);
    burn.setAccessible(true); speed.setAccessible(true);
    int n = (Integer) burn.invoke(be, level, st); float f = (Float) speed.invoke(be, level, st);
    for (int i = 0; i < 20; i++) if ((Integer) burn.invoke(be, level, st) != n || (Float) speed.invoke(be, level, st) != f) throw new IllegalStateException(name + " burns by chance in a " + kind);
    if (n != 0 || f != 1f) { var left = st.getItem().getCraftingRemainder(); out.println("x " + kind + "_burns " + name + " " + n + ":" + f + ":" + (left == null ? "-" : BuiltInRegistries.ITEM.getKey(left.create().getItem()).getPath() + "*" + left.count())); }
  }
}
