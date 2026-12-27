// Runs the real Minecraft server and takes orders on standard input, so a circuit can be stepped tick by tick and read back.
// Started by lab.js. Answers go to standard output, one order one answer, each ending in a line "ok" or "err <why>".
//   box x0 y0 z0 x1 y1 z1   the space a circuit stands in: emptied, and what "tick" watches
//   raw x y z state         puts a block there as it is: nothing round it notices
//   put x y z state         puts it there as /setblock does: its neighbours notice
//   wake                    every block in the box tells its neighbours once, from the bottom up, north to south, west to east
//   use x y z               a right-click on a lever, button, repeater, comparator, door, trapdoor, fence gate or note block
//   tick n                  n game ticks, each answered by "t <i> <block ticks waiting>" and "c x y z state" for what changed
//   all                     "c x y z state" for every block that isn't air
//   fill x y z items        what a container holds, set as it is (nothing hears of it): "slot:item:count,..." or "-" for nothing
//   seed n                  the level's random numbers start again from n before every tick: n, then n + 1... (droppers pick a slot by them)
//   Dropped items are taken away after every put, use and tick: the simulator doesn't run them, and a hopper would take them in.
//   A container's line ends in what it holds, "{slot:item:count,...}" ("{}" when empty), a comparator's in its output, "=n";
//   a moving piston's in "~state~XYn": the block it carries, X e extending or r retracting, Y s the piston's own part or b a block, n halves done;
//   "tick" says a container or comparator changed when that did, even if its state didn't.
//   facts                   for every block in the registry: "b name", "p prop v1,v2..." per property (names alphabetical, values in the
//                           game's order), "d v,v..." its default, then "s v,v... conductor sturdy center rigid source air solid fluid analog instrument firm replace drops" per state;
//                           then "i name n" for every item, n how many one slot holds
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
import net.minecraft.world.level.block.*;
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
  static long seed = Long.MIN_VALUE, steps;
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
    server.submit(() -> { server.tickRateManager().setFrozen(true); }).join();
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
    if (!(be instanceof net.minecraft.world.Container box)) return null;
    StringBuilder b = new StringBuilder("{");
    for (int i = 0; i < box.getContainerSize(); i++) {
      var it = box.getItem(i);
      if (it.isEmpty()) continue;
      if (b.length() > 1) b.append(',');
      b.append(i).append(':').append(BuiltInRegistries.ITEM.getKey(it.getItem()).getPath()).append(':').append(it.getCount());
    }
    return b.append('}').toString();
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
    if (!(be instanceof net.minecraft.world.Container)) throw new IllegalArgumentException("no container at " + p.toShortString());
    List<net.minecraft.world.item.ItemStack> items = items(be);
    for (int i = 0; i < items.size(); i++) items.set(i, net.minecraft.world.item.ItemStack.EMPTY);
    if (what.equals("-")) return;
    for (String part : what.split(",")) {
      String[] a = part.split(":");
      var item = BuiltInRegistries.ITEM.get(net.minecraft.resources.Identifier.withDefaultNamespace(a[1]));
      if (item.isEmpty()) throw new IllegalArgumentException("unknown item " + a[1]);
      int slot = Integer.parseInt(a[0]);
      if (slot < 0 || slot >= items.size()) throw new IllegalArgumentException("no slot " + slot);
      items.set(slot, new net.minecraft.world.item.ItemStack(item.get().value(), Integer.parseInt(a[2])));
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
        steps = 0;
        // torch burnout remembers recent toggles in a static map that outlives the circuit before
        Field f = RedstoneTorchBlock.class.getDeclaredField("RECENT_TOGGLES"); f.setAccessible(true);
        ((Map<?, ?>) f.get(null)).clear();
      }
      case "facts" -> facts();
      case "fill" -> fill(at(a, 1), a[4]);
      case "seed" -> seed = Long.parseLong(a[1]);
      case "raw" -> level.setBlock(at(a, 1), state(a[4]), RAW);
      case "put" -> { level.setBlock(at(a, 1), state(a[4]), Block.UPDATE_ALL); noDrops(); watch(); }
      case "wake" -> cells((p, i) -> { BlockState s = level.getBlockState(p); if (!s.isAir()) level.updateNeighborsAt(p, s.getBlock()); });
      case "use" -> { use(at(a, 1)); noDrops(); watch(); }
      case "all" -> cells((p, i) -> { BlockState s = level.getBlockState(p); seen[i] = s; seenMore[i] = s.isAir() ? null : more(p); if (!s.isAir()) say(p, s, seenMore[i]); });
      case "tick" -> {
        int n = Integer.parseInt(a[1]);
        for (int t = 1; t <= n; t++) {
          if (seed != Long.MIN_VALUE) level.getRandom().setSeed(seed + steps);
          steps++;
          step();
          noDrops(); watch();
          out.println("t " + t + " " + level.getBlockTicks().count());
          cells((p, i) -> {
            BlockState s = level.getBlockState(p); String m = s.isAir() ? null : more(p);
            if (s != seen[i] || !Objects.equals(m, seenMore[i])) { seen[i] = s; seenMore[i] = m; say(p, s, m); }
          });
        }
      }
      default -> throw new IllegalArgumentException("unknown order " + a[0]);
    }
  }

  static boolean ticking() {
    for (int x = box[0] >> 4; x <= box[3] >> 4; x++) for (int z = box[2] >> 4; z <= box[5] >> 4; z++)
      if (!level.isPositionTickingWithEntitiesLoaded(net.minecraft.world.level.ChunkPos.pack(x, z))) return false;
    return true;
  }

  static void step() throws Exception {
    server.tickRateManager().setFrozenTicksToRun(1);
    long was = level.getGameTime();
    tickServer.invoke(server, (BooleanSupplier) () -> true);
    if (level.getGameTime() != was + 1) throw new IllegalStateException("the game went on " + (level.getGameTime() - was) + " ticks, not 1");
  }

  static void noDrops() {
    BoundingBox b = new BoundingBox(box[0], box[1], box[2], box[3], box[4], box[5]);
    for (var e : level.getEntitiesOfClass(net.minecraft.world.entity.item.ItemEntity.class, AABB.of(b).inflate(8), e -> true)) e.discard();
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
    level.clearBlockEvents(b);
    for (var e : level.getEntities((net.minecraft.world.entity.Entity) null, AABB.of(b).inflate(8), e -> true)) e.discard();
    seen = new BlockState[(box[3] - box[0] + 1) * (box[4] - box[1] + 1) * (box[5] - box[2] + 1)];
    seenMore = new String[seen.length];
    Arrays.fill(seen, air);
  }

  // what the game does on a right-click, less the player
  static void use(BlockPos p) throws Exception {
    BlockState s = level.getBlockState(p);
    Block b = s.getBlock();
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
    else if (b instanceof FenceGateBlock) level.setBlock(p, s.cycle(BlockStateProperties.OPEN), 10);
    else if (b instanceof NoteBlock) {
      s = s.cycle(BlockStateProperties.NOTE);
      level.setBlock(p, s, 3);
      Method m = NoteBlock.class.getDeclaredMethod("playNote", net.minecraft.world.entity.Entity.class, BlockState.class, net.minecraft.world.level.Level.class, BlockPos.class);
      m.setAccessible(true); m.invoke(b, null, s, level, p);
    }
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
  static void facts() {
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
          + " " + (s.getPistonPushReaction().ordinal() + (s.getDestroySpeed(g, o) == -1f ? 8 : 0) + (s.hasBlockEntity() ? 16 : 0)));
      }
    }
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
    }
  }
}
