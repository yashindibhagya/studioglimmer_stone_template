import { z } from "zod";
import { body, route } from "@/server/http";
import { createProject, listProjects } from "@/server/projects";
import { nameSchema } from "@/server/schemas";
import { getCurrentUser } from "@/server/user";

export const GET = route(async () => ({ projects: await listProjects(await getCurrentUser()) }));

export const POST = route(async (req) => {
  const { name } = await body(req, z.object({ name: nameSchema }));
  return { project: await createProject(await getCurrentUser(), name) };
});
