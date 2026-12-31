import { prisma } from "@/server/db";
import { body, route } from "@/server/http";
import { colorSchema } from "@/server/schemas";
import { getCurrentUser } from "@/server/user";

export const GET = route(async () => {
  const user = await getCurrentUser();
  return { items: await prisma.stoneColor.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }) };
});

export const POST = route(async (req) => {
  const user = await getCurrentUser();
  const data = await body(req, colorSchema);
  return { item: await prisma.stoneColor.create({ data: { ...data, userId: user.id } }) };
});
