"use client";
import { Archive, ArchiveRestore, BarChart3, Copy, MoreHorizontal, Pencil, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ProjectCard } from "@/components/project-card";
import { Button, EmptyState, ErrorNote, Field, Input, Modal, PageHeader, Spinner, Tabs } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { toast } from "@/lib/toast";
import type { ProjectSummary } from "@/server/projects";

type Filter = "ACTIVE" | "DRAFT" | "COMPLETED" | "ARCHIVED";

function Menu({ project, onChanged }: { project: ProjectSummary; onChanged: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [rename, setRename] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      onChanged();
      setRename(null);
      setConfirmDelete(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      setOpen(false);
    }
  }
  const url = `/api/projects/${project.id}`;
  const archived = project.status === "ARCHIVED";
  const item = "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-sunken";

  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={`Actions for ${project.name}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}
        className="flex size-7 items-center justify-center rounded-md border border-line bg-surface/90 text-ink-soft shadow-card hover:text-ink">
        <MoreHorizontal className="size-4" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-1 w-44 overflow-hidden rounded-lg border border-line bg-surface py-1 shadow-pop">
          <button role="menuitem" className={item} onClick={() => { setRename(project.name); setOpen(false); }}><Pencil className="size-3.5" /> Rename</button>
          <button role="menuitem" className={item} onClick={() => router.push(`/projects/${project.id}/setup`)}><SlidersHorizontal className="size-3.5" /> Setup</button>
          <button role="menuitem" className={item} onClick={() => router.push(`/projects/${project.id}/report`)}><BarChart3 className="size-3.5" /> Production report</button>
          <button role="menuitem" className={item} disabled={busy} onClick={() => run(() => api(`${url}/duplicate`, { method: "POST" }), "Design duplicated.")}><Copy className="size-3.5" /> Duplicate</button>
          <button role="menuitem" className={item} disabled={busy}
            onClick={() => run(() => api(url, { method: "PATCH", json: { status: archived ? (project.stoneCount > 0 ? "COMPLETED" : "DRAFT") : "ARCHIVED" } }), archived ? "Design restored." : "Design archived.")}>
            {archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />} {archived ? "Restore" : "Archive"}
          </button>
          <button role="menuitem" className={`${item} text-bad`} onClick={() => { setConfirmDelete(true); setOpen(false); }}><Trash2 className="size-3.5" /> Delete</button>
        </div>
      )}
      <Modal open={rename !== null} onClose={() => setRename(null)} title="Rename design"
        footer={<><Button onClick={() => setRename(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={() => run(() => api(url, { method: "PATCH", json: { name: rename } }), "Design renamed.")}>Save</Button></>}>
        <Field label="Design name"><Input value={rename ?? ""} onChange={(e) => setRename(e.target.value)} maxLength={120} /></Field>
      </Modal>
      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete this design?"
        footer={<><Button onClick={() => setConfirmDelete(false)}>Keep design</Button><Button variant="danger" busy={busy} onClick={() => run(() => api(url, { method: "DELETE" }), "Design deleted.")}>Delete design</Button></>}>
        <p className="text-sm text-ink-soft">
          “{project.name}” and its {project.stoneCount.toLocaleString("en")} stones will be removed permanently. This cannot be undone. To keep it out of the way instead, archive it.
        </p>
      </Modal>
    </div>
  );
}

export default function ProjectsPage() {
  const { data, error, loading, reload } = useApi<{ projects: ProjectSummary[] }>("/api/projects");
  const [filter, setFilter] = useState<Filter>("ACTIVE");
  const projects = (data?.projects ?? []).filter((p) => (filter === "ACTIVE" ? p.status !== "ARCHIVED" : p.status === filter));
  return (
    <>
      <PageHeader
        title="My Projects"
        description={data ? `${data.projects.length} saved design${data.projects.length === 1 ? "" : "s"}` : undefined}
        actions={<Link href="/projects/new" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-ink px-3.5 text-sm font-medium text-white hover:bg-black"><Plus className="size-4" aria-hidden /> New Design</Link>}
      />
      <div className="mb-4">
        <Tabs value={filter} onChange={setFilter} tabs={[{ id: "ACTIVE", label: "Active" }, { id: "DRAFT", label: "Drafts" }, { id: "COMPLETED", label: "Completed" }, { id: "ARCHIVED", label: "Archived" }]} />
      </div>
      {error && <ErrorNote onRetry={reload}>{error}</ErrorNote>}
      {loading && <Spinner />}
      {data && projects.length === 0 && <EmptyState title={filter === "ARCHIVED" ? "Nothing archived" : "No designs here yet"}>Designs you create appear here.</EmptyState>}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
        {projects.map((p) => <ProjectCard key={p.id} project={p} menu={<Menu project={p} onChanged={reload} />} />)}
      </div>
    </>
  );
}
