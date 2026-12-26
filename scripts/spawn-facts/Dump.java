// Prints what the game itself says about every block state and monster, to check who-can-spawn's rules against.
import net.minecraft.world.level.block.state.*;
import net.minecraft.world.level.block.*;
import net.minecraft.world.level.*;
import net.minecraft.world.entity.*;
import net.minecraft.world.phys.shapes.*;
import net.minecraft.core.*;
import net.minecraft.core.registries.BuiltInRegistries;
public class Dump {
  static String t(java.util.function.Supplier<Object> f) { try { Object v = f.get(); return v instanceof Boolean b ? (b ? "1" : "0") : String.valueOf(v); } catch (Throwable e) { return "?"; } }
  public static void main(String[] a) throws Exception {
    net.minecraft.SharedConstants.tryDetectVersion(); net.minecraft.server.Bootstrap.bootStrap();
    var out = new java.io.PrintStream(new java.io.FileOutputStream(a[0]));
    BlockGetter g = EmptyBlockGetter.INSTANCE; BlockPos p = BlockPos.ZERO;
    for (Block b : BuiltInRegistries.BLOCK) for (BlockState s : b.getStateDefinition().getPossibleStates()) {
      var boxes = new StringBuilder();
      try { s.getCollisionShape(g, p).forAllBoxes((x0,y0,z0,x1,y1,z1) -> boxes.append(x0*16).append(' ').append(y0*16).append(' ').append(z0*16).append(' ').append(x1*16).append(' ').append(y1*16).append(' ').append(z1*16).append(';')); } catch (Throwable e) { boxes.append("?"); }
      int occ = 0; if (s.canOcclude() && s.useShapeForLightOcclusion()) for (Direction d : Direction.values()) if (Block.isFaceFull(s.getFaceOcclusionShape(d), d)) occ |= 1 << d.ordinal();
      final int occ1 = occ;
      out.println(String.join("|", s.toString(),
        t(() -> s.isValidSpawn(g, p, EntityTypes.ZOMBIE)), t(() -> s.isValidSpawn(g, p, EntityTypes.MAGMA_CUBE)), t(() -> s.isValidSpawn(g, p, EntityTypes.OCELOT)),
        t(() -> !s.isCollisionShapeFullBlock(g, p) && !s.isSignalSource() && s.getFluidState().isEmpty() && !EntityTypes.ZOMBIE.isBlockDangerous(s)),
        t(() -> !s.isCollisionShapeFullBlock(g, p) && !s.isSignalSource() && s.getFluidState().isEmpty() && !EntityTypes.MAGMA_CUBE.isBlockDangerous(s)),
        t(() -> s.getFluidState().isEmpty() ? "" : BuiltInRegistries.FLUID.getKey(s.getFluidState().getType()).getPath()), t(() -> s.getLightEmission()), t(() -> s.getLightDampening()), String.valueOf(occ1), boxes));
    }
    for (EntityType<?> e : BuiltInRegistries.ENTITY_TYPE) { var x = e.getSpawnAABB(0, 0, 0); out.println("E|" + BuiltInRegistries.ENTITY_TYPE.getKey(e).getPath() + "|" + e.getCategory() + "|" + e.getWidth() + "|" + e.getHeight() + "|" + x.getXsize() + "|" + x.getYsize() + "|" + t(() -> SpawnPlacements.getPlacementType(e)==SpawnPlacementTypes.ON_GROUND) + "|" + e.fireImmune() + "|" + t(()->e.isBlockDangerous(Blocks.WITHER_ROSE.defaultBlockState()))); }
    out.close(); System.exit(0);
  }
}
