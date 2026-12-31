import { purchaseQuantity } from "@/core/stats";
import { prisma } from "@/server/db";
import { HttpError, route } from "@/server/http";
import { requireProject } from "@/server/projects";
import { getCurrentUser } from "@/server/user";

/**
 * The explicit "use stock for production" step. Stock never changes when a design is merely
 * generated or saved; it changes here, once, with a transaction recorded for each line.
 */
export const POST = route(async (req, ctx: RouteContext<"/api/projects/[id]/deduct">) => {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  const project = await requireProject(user, id);
  const { includeWastage } = (await req.json().catch(() => ({}))) as { includeWastage?: boolean };
  const wastage = includeWastage ? Number((project.config as { wastagePercent?: number })?.wastagePercent ?? user.settings.wastagePercent) : 0;
  const groups = await prisma.designStone.groupBy({ by: ["stoneSizeId", "stoneColorId"], where: { projectId: id, status: "ACTIVE" }, _count: { _all: true } });
  if (groups.length === 0) throw new HttpError(400, "This design has no stones yet.");
  const inventory = await prisma.inventory.findMany({ where: { userId: user.id } });
  const byKey = new Map(inventory.map((r) => [`${r.stoneColorId}|${r.stoneSizeId}`, r]));
  const lines = groups.map((g) => ({ row: byKey.get(`${g.stoneColorId}|${g.stoneSizeId}`), need: purchaseQuantity(g._count._all, wastage) }));
  const short = lines.filter((l) => !l.row || l.row.availableQuantity < l.need).length;
  if (short > 0) throw new HttpError(409, `Stock is too low for ${short} colour and size combination${short === 1 ? "" : "s"}. Add the missing stock first.`);
  await prisma.$transaction(
    lines.flatMap((l) => [
      prisma.inventory.update({ where: { id: l.row!.id }, data: { availableQuantity: { decrement: l.need } } }),
      prisma.inventoryTransaction.create({ data: { inventoryId: l.row!.id, type: "PRODUCTION", quantity: -l.need, reference: `Production: ${project.name}` } }),
    ]),
  );
  return { deducted: lines.reduce((s, l) => s + l.need, 0) };
});
