import { prisma } from "@/server/db";
import { body, notFound, route } from "@/server/http";
import { sizeSchema } from "@/server/schemas";
import { getCurrentUser } from "@/server/user";

type Ctx = RouteContext<"/api/sizes/[id]">;

async function own(id: string) {
  const user = await getCurrentUser();
  const item = await prisma.stoneSize.findFirst({ where: { id, userId: user.id } });
  if (!item) throw notFound();
  return item;
}

export const PATCH = route(async (req, ctx: Ctx) => {
  const { id } = await ctx.params;
  await own(id);
  const data = await body(req, sizeSchema.partial());
  return { item: await prisma.stoneSize.update({ where: { id }, data }) };
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const { id } = await ctx.params;
  await own(id);
  await prisma.stoneSize.delete({ where: { id } });
});
