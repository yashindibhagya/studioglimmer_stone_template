"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { projectHref } from "@/components/project-card";
import { EmptyState, ErrorNote, PageHeader, Spinner } from "@/components/ui";
import { useApi } from "@/lib/api";
import type { ProjectSummary } from "@/server/projects";
import Link from "next/link";

/** "Design Editor" in the menu opens the design that was worked on last. */
export default function EditorIndexPage() {
  const router = useRouter();
  const { data, error, loading } = useApi<{ projects: ProjectSummary[] }>("/api/projects");
  const latest = data?.projects.find((p) => p.status !== "ARCHIVED");
  useEffect(() => {
    if (latest) router.replace(projectHref(latest));
  }, [latest, router]);
  return (
    <>
      <PageHeader title="Design Editor" />
      {error && <ErrorNote>{error}</ErrorNote>}
      {(loading || latest) && <Spinner label="Opening your latest design…" />}
      {data && !latest && (
        <EmptyState title="No design to edit yet" action={<Link href="/projects/new" className="text-sm font-medium underline">Create a design</Link>}>
          The editor opens the design you worked on most recently.
        </EmptyState>
      )}
    </>
  );
}
