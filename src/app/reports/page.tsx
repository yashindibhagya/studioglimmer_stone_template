"use client";
import Link from "next/link";
import { timeAgo } from "@/components/project-card";
import { Card, EmptyState, ErrorNote, PageHeader, Spinner, StatusBadge, td, th } from "@/components/ui";
import { useApi } from "@/lib/api";
import type { ProjectSummary } from "@/server/projects";

export default function ReportsPage() {
  const { data, error, loading, reload } = useApi<{ projects: ProjectSummary[] }>("/api/projects");
  const projects = (data?.projects ?? []).filter((p) => p.stoneCount > 0);
  return (
    <>
      <PageHeader title="Production Reports" description="Stone quantities, stock shortages and costs for each design. Open a design to see its full report." />
      {error && <ErrorNote onRetry={reload}>{error}</ErrorNote>}
      {loading && <Spinner />}
      {data && projects.length === 0 && <EmptyState title="No reports yet">A report appears here once a design has stones.</EmptyState>}
      {projects.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full">
            <thead><tr className="border-b border-line"><th className={th}>Design</th><th className={th}>Status</th><th className={th}>Canvas</th><th className={`${th} text-right`}>Stones</th><th className={th}>Last edited</th><th className={th} /></tr></thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id} className="border-b border-line last:border-0">
                  <td className={`${td} font-medium`}>{p.name}</td>
                  <td className={td}><StatusBadge status={p.status} /></td>
                  <td className={`${td} tabular text-ink-soft`}>{p.canvasWidthMm / 10} × {p.canvasHeightMm / 10} cm</td>
                  <td className={`${td} tabular text-right font-medium`}>{p.stoneCount.toLocaleString("en")}</td>
                  <td className={`${td} text-ink-soft`}>{timeAgo(p.updatedAt)}</td>
                  <td className={`${td} text-right`}><Link href={`/projects/${p.id}/report`} className="text-sm font-medium underline underline-offset-2">Open report</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
