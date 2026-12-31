import { prisma } from "@/server/db";
import { body, HttpError, route } from "@/server/http";
import { inventorySchema } from "@/server/schemas";
import { getCurrentUser } from "@/server/user";

export const GET = route(async () => {
  const user = await getCurrentUser();
  const [items, transactions] = await Promise.all([
    prisma.inventory.findMany({ where: { userId: user.id }, include: { size: true, color: true }, orderBy: [{ color: { name: "asc" } }, { size: { diameterMm: "asc" } }] }),
    prisma.inventoryTransaction.findMany({
      where: { inventory: { userId: user.id } }, orderBy: { createdAt: "desc" }, take: 100,
      include: { inventory: { include: { size: true, color: true } } },
    }),
  ]);
  return { items, transactions };
});

export const POST = route(async (req) => {
  const user = await getCurrentUser();
  const data = await body(req, inventorySchema);
  const [size, color] = await Promise.all([
    prisma.stoneSize.findFirst({ where: { id: data.stoneSizeId, userId: user.id } }),
    prisma.stoneColor.findFirst({ where: { id: data.stoneColorId, userId: user.id } }),
  ]);
  if (!size || !color) throw new HttpError(400, "Choose a stone size and colour from your library.");
  if (await prisma.inventory.findFirst({ where: { userId: user.id, stoneSizeId: size.id, stoneColorId: color.id } })) {
    throw new HttpError(409, `${color.name} ${size.name} is already in your inventory.`);
  }
  const item = await prisma.$transaction(async (tx) => {
    const created = await tx.inventory.create({ data: { ...data, userId: user.id } });
    if (data.availableQuantity > 0) {
      await tx.inventoryTransaction.create({ data: { inventoryId: created.id, type: "ADJUSTMENT", quantity: data.availableQuantity, reference: "Opening stock" } });
    }
    return created;
  });
  return { item };
});
