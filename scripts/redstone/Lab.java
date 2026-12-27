// Runs the real Minecraft server and takes orders on standard input, so a circuit can be stepped tick by tick and read back.
// Started by lab.js. Answers go to standard output, one order one answer, each ending in a line "ok" or "err <why>".
//   box x0 y0 z0 x1 y1 z1   the space a circuit stands in: emptied, and what "tick" watches
//   raw x y z state         puts a block there as it is: nothing round it notices
//   put x y z state         puts it there as /setblock does: its neighbours notice
//   wake                    every block in the box tells its neighbours once, from the bottom up, north to south, west to east
//   use x y z               a right-click on a lever, button, repeater or comparator
//   tick n                  n game ticks, each answered by "t <i> <block ticks waiting>" and "c x y z state" for what changed
//   all                     "c x y z state" for every block that isn't air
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
  static Method tickServer;
  static int[] box;
  static BlockState[] seen;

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
  static void say(BlockPos p, BlockState s) {
    out.println("c " + p.getX() + " " + p.getY() + " " + p.getZ() + " " + BlockStateParser.serialize(s));
  }

  static void run(String[] a) throws Exception {
    switch (a[0]) {
      case "box" -> {
        if (box != null) empty();
        box = new int[6]; for (int i = 0; i < 6; i++) box[i] = Integer.parseInt(a[i + 1]);
        for (int x = (box[0] >> 4) - 1; x <= (box[3] >> 4) + 1; x++) for (int z = (box[2] >> 4) - 1; z <= (box[5] >> 4) + 1; z++) level.setChunkForced(x, z, true);
        // a forced chunk only ticks once the game has gone round a few times
        for (int i = 0; i < 40; i++) step();
        empty();
      }
      case "raw" -> level.setBlock(at(a, 1), state(a[4]), RAW);
      case "put" -> level.setBlock(at(a, 1), state(a[4]), Block.UPDATE_ALL);
      case "wake" -> cells((p, i) -> { BlockState s = level.getBlockState(p); if (!s.isAir()) level.updateNeighborsAt(p, s.getBlock()); });
      case "use" -> use(at(a, 1));
      case "all" -> cells((p, i) -> { BlockState s = level.getBlockState(p); seen[i] = s; if (!s.isAir()) say(p, s); });
      case "tick" -> {
        int n = Integer.parseInt(a[1]);
        for (int t = 1; t <= n; t++) {
          step();
          out.println("t " + t + " " + level.getBlockTicks().count());
          cells((p, i) -> { BlockState s = level.getBlockState(p); if (s != seen[i]) { seen[i] = s; say(p, s); } });
        }
      }
      default -> throw new IllegalArgumentException("unknown order " + a[0]);
    }
  }

  static void step() throws Exception {
    server.tickRateManager().setFrozenTicksToRun(1);
    long was = level.getGameTime();
    tickServer.invoke(server, (BooleanSupplier) () -> true);
    if (level.getGameTime() != was + 1) throw new IllegalStateException("the game went on " + (level.getGameTime() - was) + " ticks, not 1");
  }

  static void empty() throws Exception {
    BoundingBox b = new BoundingBox(box[0] - 1, box[1] - 1, box[2] - 1, box[3] + 1, box[4] + 1, box[5] + 1);
    BlockState air = Blocks.AIR.defaultBlockState();
    cells((p, i) -> level.setBlock(p, air, RAW));
    level.getBlockTicks().clearArea(b);
    level.clearBlockEvents(b);
    for (var e : level.getEntities((net.minecraft.world.entity.Entity) null, AABB.of(b).inflate(8), e -> true)) e.discard();
    seen = new BlockState[(box[3] - box[0] + 1) * (box[4] - box[1] + 1) * (box[5] - box[2] + 1)];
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
    else throw new IllegalArgumentException("can't use " + BlockStateParser.serialize(s));
  }
}
