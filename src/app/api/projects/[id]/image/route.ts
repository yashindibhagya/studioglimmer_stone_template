import { validateImageFile } from "@/core/image/validate";
import { prisma } from "@/server/db";
import { HttpError, route } from "@/server/http";
import { requireProject } from "@/server/projects";
import { putFile } from "@/server/storage";
import { getCurrentUser } from "@/server/user";

const COLUMN = { original: "originalImageUrl", processed: "processedImageUrl", thumbnail: "thumbnailUrl" } as const;

/** Stores an image for a project. The original upload is kept untouched; edits are saved separately. */
export const POST = route(async (req, ctx: RouteContext<"/api/projects/[id]/image">) => {
  const { id } = await ctx.params;
  await requireProject(await getCurrentUser(), id);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "The upload could not be read. Please try again.");
  }
  const kind = String(form.get("kind") ?? "original") as keyof typeof COLUMN;
  const file = form.get("file");
  if (!(kind in COLUMN)) throw new HttpError(400, "Unknown image type.");
  if (!(file instanceof File)) throw new HttpError(400, "Choose an image to upload.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let format;
  try {
    format = validateImageFile(bytes);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  const url = await putFile(`projects/${id}/${kind}.${format === "jpeg" ? "jpg" : format}`, bytes);
  await prisma.project.update({ where: { id }, data: { [COLUMN[kind]]: url } });
  return { url };
});
