import { normalizeConfig, packStones, type ProjectConfig, type ProjectStatus, type StonePayload } from "@/core/project";
import type { Stone } from "@/core/types";
import { validateCanvas } from "@/core/units";
import { prisma } from "./db";
import { HttpError, notFound } from "./http";
import { copyFolder, deleteFolder } from "./storage";
import type { CurrentUser } from "./user";

export interface ProjectSummary {
  id: string;
  name: string;
  status: ProjectStatus;
  canvasWidthMm: number;
  canvasHeightMm: number;
  thumbnailUrl: string | null;
  originalImageUrl: string | null;
  stoneCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDetail extends Omit<ProjectSummary, "stoneCount"> {
  processedImageUrl: string | null;
  config: ProjectConfig;
}

/** Stone counts come from the stone rows, never from a stored number. */
async function stoneCounts(projectIds: string[]): Promise<Map<string, number>> {
  if (projectIds.length === 0) return new Map();
  const rows = await prisma.designStone.groupBy({ by: ["projectId"], where: { projectId: { in: projectIds }, status: "ACTIVE" }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.projectId, r._count._all]));
}

export async function listProjects(user: CurrentUser, opts: { limit?: number } = {}): Promise<ProjectSummary[]> {
  const projects = await prisma.project.findMany({ where: { userId: user.id }, orderBy: { updatedAt: "desc" }, take: opts.limit });
  const counts = await stoneCounts(projects.map((p) => p.id));
  return projects.map((p) => ({
    id: p.id, name: p.name, status: p.status, canvasWidthMm: p.canvasWidthMm, canvasHeightMm: p.canvasHeightMm,
    thumbnailUrl: p.thumbnailUrl, originalImageUrl: p.originalImageUrl, stoneCount: counts.get(p.id) ?? 0,
    createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
  }));
}

export async function requireProject(user: CurrentUser, id: string) {
  const p = await prisma.project.findFirst({ where: { id, userId: user.id } });
  if (!p) throw notFound("Project");
  return p;
}

export async function getProject(user: CurrentUser, id: string): Promise<ProjectDetail> {
  const p = await requireProject(user, id);
  return {
    id: p.id, name: p.name, status: p.status, canvasWidthMm: p.canvasWidthMm, canvasHeightMm: p.canvasHeightMm,
    thumbnailUrl: p.thumbnailUrl, originalImageUrl: p.originalImageUrl, processedImageUrl: p.processedImageUrl,
    config: normalizeConfig(p.config, user.settings), createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
  };
}

export async function createProject(user: CurrentUser, name: string): Promise<ProjectDetail> {
  const config = normalizeConfig({}, user.settings);
  // New projects start with the library's default sizes and every enabled colour.
  const [sizes, colors] = await Promise.all([
    prisma.stoneSize.findMany({ where: { userId: user.id, enabled: true }, orderBy: { diameterMm: "asc" } }),
    prisma.stoneColor.findMany({ where: { userId: user.id, enabled: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const defaults = sizes.filter((s) => s.isDefault);
  config.sizeIds = (defaults.length ? defaults : sizes).map((s) => s.id);
  config.colorIds = colors.map((c) => c.id);
  const p = await prisma.project.create({
    data: { userId: user.id, name, canvasWidthMm: config.canvas.widthMm, canvasHeightMm: config.canvas.heightMm, config: config as object },
  });
  return getProject(user, p.id);
}

export async function updateProject(
  user: CurrentUser,
  id: string,
  patch: { name?: string; status?: ProjectStatus; config?: ProjectConfig },
): Promise<ProjectDetail> {
  await requireProject(user, id);
  const data: Record<string, unknown> = {};
  if (patch.name !== undefined) data.name = patch.name;
  if (patch.status !== undefined) data.status = patch.status;
  if (patch.config !== undefined) {
    const config = normalizeConfig(patch.config, user.settings);
    const errors = validateCanvas(config.canvas);
    if (errors.length) throw new HttpError(400, errors.join(" "));
    data.config = config;
    // The canvas columns mirror the config so projects can be listed without parsing JSON.
    data.canvasWidthMm = config.canvas.widthMm;
    data.canvasHeightMm = config.canvas.heightMm;
  }
  await prisma.project.update({ where: { id }, data });
  return getProject(user, id);
}

export async function deleteProject(user: CurrentUser, id: string): Promise<void> {
  await requireProject(user, id);
  await prisma.project.delete({ where: { id } });
  await deleteFolder(`projects/${id}`);
}

export async function duplicateProject(user: CurrentUser, id: string): Promise<ProjectDetail> {
  const src = await requireProject(user, id);
  const swap = (url: string | null, newId: string) => (url ? url.replace(`/projects/${id}/`, `/projects/${newId}/`) : null);
  const copy = await prisma.$transaction(async (tx) => {
    const created = await tx.project.create({
      data: {
        userId: user.id, name: `${src.name} (copy)`, canvasWidthMm: src.canvasWidthMm, canvasHeightMm: src.canvasHeightMm,
        status: src.status === "ARCHIVED" ? "DRAFT" : src.status, config: src.config as object,
      },
    });
    await tx.project.update({
      where: { id: created.id },
      data: { originalImageUrl: swap(src.originalImageUrl, created.id), processedImageUrl: swap(src.processedImageUrl, created.id), thumbnailUrl: swap(src.thumbnailUrl, created.id) },
    });
    await tx.$executeRaw`
      INSERT INTO design_stones (id, project_id, seq, x_mm, y_mm, diameter_mm, stone_size_id, stone_color_id, rotation, status)
      SELECT ${created.id} || '-' || seq, ${created.id}, seq, x_mm, y_mm, diameter_mm, stone_size_id, stone_color_id, rotation, status
      FROM design_stones WHERE project_id = ${id}`;
    return created;
  });
  await copyFolder(`projects/${id}`, `projects/${copy.id}`);
  return getProject(user, copy.id);
}

export async function loadStones(user: CurrentUser, projectId: string): Promise<StonePayload> {
  await requireProject(user, projectId);
  const rows = await prisma.designStone.findMany({ where: { projectId }, orderBy: { seq: "asc" } });
  const stones: Stone[] = rows.map((r) => ({
    id: r.seq, x: r.xMm, y: r.yMm, d: r.diameterMm, sizeId: r.stoneSizeId, colorId: r.stoneColorId, rotation: r.rotation, active: r.status === "ACTIVE",
  }));
  return packStones(stones);
}

const CHUNK = 4000;

/** Replaces a project's stones with the given set, atomically. */
export async function saveStones(user: CurrentUser, projectId: string, stones: Stone[], status?: ProjectStatus): Promise<{ saved: number }> {
  await requireProject(user, projectId);
  const [sizes, colors] = await Promise.all([
    prisma.stoneSize.findMany({ where: { userId: user.id }, select: { id: true } }),
    prisma.stoneColor.findMany({ where: { userId: user.id }, select: { id: true } }),
  ]);
  const sizeIds = new Set(sizes.map((s) => s.id)), colorIds = new Set(colors.map((c) => c.id));
  const seen = new Set<number>();
  for (const s of stones) {
    if (!Number.isInteger(s.id) || s.id < 1 || seen.has(s.id)) throw new HttpError(400, "Stone IDs must be unique positive whole numbers.");
    seen.add(s.id);
    if (![s.x, s.y, s.d, s.rotation].every(Number.isFinite) || s.d <= 0) throw new HttpError(400, `Stone ${s.id} has invalid measurements.`);
    if (!sizeIds.has(s.sizeId)) throw new HttpError(400, "The design uses a stone size that is no longer in the library.");
    if (!colorIds.has(s.colorId)) throw new HttpError(400, "The design uses a colour that is no longer in the library.");
  }
  await prisma.$transaction(
    async (tx) => {
      await tx.designStone.deleteMany({ where: { projectId } });
      for (let i = 0; i < stones.length; i += CHUNK) {
        await tx.designStone.createMany({
          data: stones.slice(i, i + CHUNK).map((s) => ({
            id: `${projectId}-${s.id}`, projectId, seq: s.id, xMm: s.x, yMm: s.y, diameterMm: s.d,
            stoneSizeId: s.sizeId, stoneColorId: s.colorId, rotation: s.rotation, status: s.active ? ("ACTIVE" as const) : ("DELETED" as const),
          })),
        });
      }
      await tx.project.update({ where: { id: projectId }, data: status ? { status } : { updatedAt: new Date() } });
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  return { saved: stones.length };
}
