import { prisma } from "@/server/db";
import { body, HttpError, notFound, route } from "@/server/http";
import { transactionSchema } from "@/server/schemas";
import { getCurrentUser } from "@/server/user";

/** The only way stock quantities change: every change is recorded with its reason. */
export const POST = route(async (req, ctx: RouteContext<"/api/inventory/[id]/transactions">) => {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  const item = await prisma.inventory.findFirst({ where: { id, userId: user.id } });
  if (!item) throw notFound("Inventory item");
  const t = await body(req, transactionSchema);
  if (t.type !== "ADJUSTMENT" && t.quantity < 0) throw new HttpError(400, "Enter the quantity as a positive number.");
  const change = t.type === "PRODUCTION" ? -t.quantity : t.quantity;
  if (item.availableQuantity + change < 0) throw new HttpError(400, `Only ${item.availableQuantity.toLocaleString("en")} in stock.`);
  const [updated] = await prisma.$transaction([
    prisma.inventory.update({ where: { id }, data: { availableQuantity: { increment: change } } }),
    prisma.inventoryTransaction.create({ data: { inventoryId: id, type: t.type, quantity: change, reference: t.reference } }),
  ]);
  return { item: updated };
});
