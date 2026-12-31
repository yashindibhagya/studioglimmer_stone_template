import { route } from "@/server/http";
import { duplicateProject } from "@/server/projects";
import { getCurrentUser } from "@/server/user";

export const POST = route(async (_req, ctx: RouteContext<"/api/projects/[id]/duplicate">) => ({
  project: await duplicateProject(await getCurrentUser(), (await ctx.params).id),
}));
