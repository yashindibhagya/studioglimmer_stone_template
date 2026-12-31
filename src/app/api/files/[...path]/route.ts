import { detectImageKind, IMAGE_MIME } from "@/core/image/validate";
import { prisma } from "@/server/db";
import { notFound, route } from "@/server/http";
import { getFile } from "@/server/storage";
import { getCurrentUser } from "@/server/user";

/** Serves stored project images, only to the project's owner. */
export const GET = route(async (_req, ctx: RouteContext<"/api/files/[...path]">) => {
  const { path } = await ctx.params;
  if (path.length !== 3 || path[0] !== "projects") throw notFound("File");
  const user = await getCurrentUser();
  if (!(await prisma.project.findFirst({ where: { id: path[1], userId: user.id }, select: { id: true } }))) throw notFound("File");
  const bytes = await getFile(path.join("/"));
  if (!bytes) throw notFound("File");
  const kind = detectImageKind(bytes);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": kind ? IMAGE_MIME[kind] : "application/octet-stream",
      "Cache-Control": "private, max-age=31536000, immutable",
      // Uploaded SVGs must never run scripts if opened directly.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
