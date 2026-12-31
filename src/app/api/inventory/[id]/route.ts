import { prisma } from "@/server/db";
import { body, notFound, route } from "@/server/http";
import { inventorySchema } from "@/server/schemas";
import { getCurrentUser } from "@/server/user";

type Ctx = RouteContext<"/api/inventory/[id]">;

async function own(id: string) {
  const user = await getCurrentUser();
  const item = await prisma.inventory.findFirst({ where: { id, userId: user.id } });
  if (!item) throw notFound("Inventory item");
  return item;
}

/** Edits supplier, cost and pack size. Quantities change only through transactions. */
export const PATCH = route(async (req, ctx: Ctx) => {
  const { id } = await ctx.params;
  await own(id);
  const data = await body(req, inventorySchema.pick({ unitCost: true, packQuantity: true, supplier: true }).partial());
  return { item: await prisma.inventory.update({ where: { id }, data }) };
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const { id } = await ctx.params;
  await own(id);
  await prisma.inventory.delete({ where: { id } });
});
