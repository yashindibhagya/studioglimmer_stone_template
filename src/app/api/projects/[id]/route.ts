import { z } from "zod";
import type { ProjectConfig } from "@/core/project";
import { body, route } from "@/server/http";
import { deleteProject, getProject, updateProject } from "@/server/projects";
import { nameSchema, statusSchema } from "@/server/schemas";
import { getCurrentUser } from "@/server/user";

type Ctx = RouteContext<"/api/projects/[id]">;

export const GET = route(async (_req, ctx: Ctx) => ({ project: await getProject(await getCurrentUser(), (await ctx.params).id) }));

export const PATCH = route(async (req, ctx: Ctx) => {
  const patch = await body(req, z.object({ name: nameSchema.optional(), status: statusSchema.optional(), config: z.record(z.string(), z.unknown()).optional() }));
  const project = await updateProject(await getCurrentUser(), (await ctx.params).id, { ...patch, config: patch.config as ProjectConfig | undefined });
  return { project };
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  await deleteProject(await getCurrentUser(), (await ctx.params).id);
});
