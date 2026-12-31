import { prisma } from "@/server/db";
import { body, route } from "@/server/http";
import { sizeSchema } from "@/server/schemas";
import { getCurrentUser } from "@/server/user";

export const GET = route(async () => {
  const user = await getCurrentUser();
  return { items: await prisma.stoneSize.findMany({ where: { userId: user.id }, orderBy: { diameterMm: "asc" } }) };
});

export const POST = route(async (req) => {
  const user = await getCurrentUser();
  const data = await body(req, sizeSchema);
  return { item: await prisma.stoneSize.create({ data: { ...data, userId: user.id } }) };
});
