"use client";
import { BarChart3, Boxes, Gem, Plus } from "lucide-react";
import Link from "next/link";
import { ProjectCard } from "@/components/project-card";
import { Card, EmptyState, ErrorNote, PageHeader, Spinner } from "@/components/ui";
import { useApi } from "@/lib/api";
import type { ProjectSummary } from "@/server/projects";

interface Dashboard {
  recent: ProjectSummary[];
  totalProjects: number;
  statusCounts: Record<string, number>;
  inventoryLines: number;
  stonesInStock: number;
  totalStones: number;
}

const newDesign = (
  <Link href="/projects/new" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-ink px-3.5 text-sm font-medium text-white hover:bg-black">
    <Plus className="size-4" aria-hidden /> New Design
  </Link>
);

export default function DashboardPage() {
  const { data, error, loading, reload } = useApi<Dashboard>("/api/dashboard");
  return (
    <>
      <PageHeader title="Dashboard" description="Your rhinestone designs, stock and production at a glance." actions={newDesign} />
      {error && <ErrorNote onRetry={reload}>{error}</ErrorNote>}
      {loading && <Spinner />}
      {data && (
        <div className="space-y-7">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "Saved projects", value: data.totalProjects },
              { label: "Completed", value: data.statusCounts.COMPLETED ?? 0 },
              { label: "Drafts", value: data.statusCounts.DRAFT ?? 0 },
              { label: "Stones placed", value: data.totalStones },
            ].map((s) => (
              <Card key={s.label} className="px-4 py-3.5">
                <p className="text-xs text-ink-faint">{s.label}</p>
                <p className="tabular mt-1 text-2xl font-semibold tracking-tight">{s.value.toLocaleString("en")}</p>
              </Card>
            ))}
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {[
              { href: "/inventory", icon: Boxes, title: "Stone inventory", text: `${data.inventoryLines} stock lines · ${data.stonesInStock.toLocaleString("en")} stones on hand` },
              { href: "/reports", icon: BarChart3, title: "Production reports", text: "Quantities, shortages and costs for each design" },
              { href: "/library", icon: Gem, title: "Stone library", text: "Sizes, diameters, clearances and colours" },
            ].map((q) => (
              <Link key={q.href} href={q.href} className="flex items-start gap-3 rounded-lg border border-line bg-surface px-4 py-3.5 shadow-card transition-colors hover:border-line-strong">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-sunken text-ink-soft">
                  <q.icon className="size-4" aria-hidden />
                </span>
                <span>
                  <span className="block text-sm font-medium">{q.title}</span>
                  <span className="block text-xs text-ink-faint">{q.text}</span>
                </span>
              </Link>
            ))}
          </div>

          <section>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-sm font-semibold">Recently edited</h2>
              <Link href="/projects" className="text-xs text-ink-soft underline-offset-2 hover:underline">All projects</Link>
            </div>
            {data.recent.length === 0 ? (
              <EmptyState title="No designs yet" action={newDesign}>
                Upload an image, set the real canvas size and let the engine place every stone.
              </EmptyState>
            ) : (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
                {data.recent.map((p) => <ProjectCard key={p.id} project={p} />)}
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
