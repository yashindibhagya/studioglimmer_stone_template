import { prisma } from "@/server/db";
import { body, notFound, route } from "@/server/http";
import { colorSchema } from "@/server/schemas";
import { getCurrentUser } from "@/server/user";

type Ctx = RouteContext<"/api/colors/[id]">;

async function own(id: string) {
  const user = await getCurrentUser();
  const item = await prisma.stoneColor.findFirst({ where: { id, userId: user.id } });
  if (!item) throw notFound();
  return item;
}

export const PATCH = route(async (req, ctx: Ctx) => {
  const { id } = await ctx.params;
  await own(id);
  const data = await body(req, colorSchema.partial());
  return { item: await prisma.stoneColor.update({ where: { id }, data }) };
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const { id } = await ctx.params;
  await own(id);
  await prisma.stoneColor.delete({ where: { id } });
});
