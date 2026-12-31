"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, ErrorNote, Field, Input, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";

export default function NewProjectPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Give the design a name.");
    setBusy(true);
    setError(null);
    try {
      const { project } = await api<{ project: { id: string } }>("/api/projects", { json: { name } });
      router.push(`/projects/${project.id}/setup`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="New Design" description="Name the design, then upload an image and set up the canvas step by step." />
      <Card className="max-w-lg p-5">
        <form onSubmit={create} className="space-y-4">
          <Field label="Design name" hint="For example: Sports car canvas 30 × 40.">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Design name" />
          </Field>
          {error && <ErrorNote>{error}</ErrorNote>}
          <Button type="submit" variant="primary" busy={busy}>Create design</Button>
        </form>
      </Card>
    </>
  );
}
