import { z } from "zod";
import { prisma } from "@/server/db";
import { body, route } from "@/server/http";
import { requireProject } from "@/server/projects";
import { getCurrentUser } from "@/server/user";

type Ctx = RouteContext<"/api/projects/[id]/exports">;

export const GET = route(async (_req, ctx: Ctx) => {
  const { id } = await ctx.params;
  await requireProject(await getCurrentUser(), id);
  return { exports: await prisma.projectExport.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 50 }) };
});

/** Records that an export was made. Files are generated in the browser, so there is no stored copy. */
export const POST = route(async (req, ctx: Ctx) => {
  const { id } = await ctx.params;
  await requireProject(await getCurrentUser(), id);
  const { exportType } = await body(req, z.object({ exportType: z.string().min(1).max(40) }));
  return { export: await prisma.projectExport.create({ data: { projectId: id, exportType } }) };
});
