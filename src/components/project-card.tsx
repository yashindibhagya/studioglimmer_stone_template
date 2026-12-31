"use client";
import { ImageIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { ProjectSummary } from "@/server/projects";
import { StatusBadge } from "./ui";

export function projectHref(p: Pick<ProjectSummary, "id" | "stoneCount">): string {
  return p.stoneCount > 0 ? `/projects/${p.id}/editor` : `/projects/${p.id}/setup`;
}

export function timeAgo(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
}

export function ProjectCard({ project, menu }: { project: ProjectSummary; menu?: ReactNode }) {
  const image = project.thumbnailUrl ?? project.originalImageUrl;
  return (
    <div className="group relative overflow-hidden rounded-lg border border-line bg-surface shadow-card transition-shadow hover:shadow-pop">
      <Link href={projectHref(project)} className="block">
        <div className="flex aspect-[4/3] items-center justify-center overflow-hidden bg-sunken">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt="" className="size-full object-contain" loading="lazy" />
          ) : (
            <ImageIcon className="size-6 text-ink-faint" aria-hidden />
          )}
        </div>
        <div className="space-y-1.5 p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="truncate text-sm font-medium" title={project.name}>{project.name}</p>
            <StatusBadge status={project.status} />
          </div>
          <p className="tabular text-xs text-ink-faint">
            {project.canvasWidthMm / 10} × {project.canvasHeightMm / 10} cm · {project.stoneCount.toLocaleString("en")} stones
          </p>
          <p className="text-xs text-ink-faint">Edited {timeAgo(project.updatedAt)}</p>
        </div>
      </Link>
      {menu && <div className="absolute right-2 top-2">{menu}</div>}
    </div>
  );
}
