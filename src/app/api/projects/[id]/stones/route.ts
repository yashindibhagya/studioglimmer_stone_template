import { unpackStones } from "@/core/project";
import { body, route } from "@/server/http";
import { loadStones, saveStones } from "@/server/projects";
import { stonePayloadSchema } from "@/server/schemas";
import { getCurrentUser } from "@/server/user";

type Ctx = RouteContext<"/api/projects/[id]/stones">;

export const GET = route(async (_req, ctx: Ctx) => loadStones(await getCurrentUser(), (await ctx.params).id));

export const PUT = route(async (req, ctx: Ctx) => {
  const payload = await body(req, stonePayloadSchema);
  return saveStones(await getCurrentUser(), (await ctx.params).id, unpackStones(payload), payload.status);
});
