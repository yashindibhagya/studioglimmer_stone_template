"use client";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { hexToRgb, normalizeHex, rgbToHex } from "@/core/color";
import { Badge, Button, Card, ErrorNote, Field, Input, Modal, Notice, NumberInput, PageHeader, Spinner, Swatch, Tabs, td, th, Toggle } from "@/components/ui";
import { api } from "@/lib/api";
import { useLibrary, type ColorRecord, type SizeRecord } from "@/lib/library";
import { toast } from "@/lib/toast";

type SizeDraft = Pick<SizeRecord, "name" | "diameterMm" | "clearanceMm" | "enabled" | "isDefault"> & { id?: string };
type ColorDraft = Pick<ColorRecord, "name" | "hex" | "enabled"> & { id?: string; label: string };

async function save(kind: "sizes" | "colors", draft: { id?: string; [key: string]: unknown }, done: () => void) {
  const { id, ...json } = draft;
  try {
    await api(id ? `/api/${kind}/${id}` : `/api/${kind}`, { method: id ? "PATCH" : "POST", json });
    toast.success("Saved.");
    done();
  } catch (e) {
    toast.error((e as Error).message);
  }
}

function SizeTable({ sizes, reload }: { sizes: SizeRecord[]; reload: () => void }) {
  const [draft, setDraft] = useState<SizeDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (s: SizeRecord, json: Partial<SizeRecord>) => api(`/api/sizes/${s.id}`, { method: "PATCH", json }).then(reload, (e) => toast.error(e.message));
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <p className="text-xs text-ink-faint">Diameters are nominal and differ between suppliers. Measure your own stones and adjust them here.</p>
        <Button size="sm" variant="primary" onClick={() => setDraft({ name: "", diameterMm: 3, clearanceMm: 0.2, enabled: true, isDefault: false })}><Plus className="size-3.5" /> Add size</Button>
      </div>
      <table className="w-full">
        <thead><tr className="border-b border-line"><th className={th}>Size</th><th className={th}>Diameter</th><th className={th}>Radius</th><th className={th}>Clearance</th><th className={th}>Centre spacing</th><th className={th}>Enabled</th><th className={th}>Default</th><th className={th} /></tr></thead>
        <tbody>
          {sizes.map((s) => (
            <tr key={s.id} className="border-b border-line last:border-0">
              <td className={td}>
                <span className="flex items-center gap-2.5">
                  <span className="flex w-7 justify-center"><span className="rounded-full bg-ink" style={{ width: s.diameterMm * 3.5, height: s.diameterMm * 3.5 }} /></span>
                  <span className="font-medium">{s.name}</span>
                  {s.isCustom && <Badge>Custom</Badge>}
                </span>
              </td>
              <td className={`${td} tabular`}>{s.diameterMm} mm</td>
              <td className={`${td} tabular text-ink-soft`}>{Number((s.diameterMm / 2).toFixed(3))} mm</td>
              <td className={`${td} tabular`}>{s.clearanceMm} mm</td>
              <td className={`${td} tabular text-ink-soft`}>{Number((s.diameterMm + s.clearanceMm).toFixed(3))} mm</td>
              <td className={td}><input type="checkbox" aria-label={`Enable ${s.name}`} checked={s.enabled} onChange={(e) => patch(s, { enabled: e.target.checked })} /></td>
              <td className={td}><input type="checkbox" aria-label={`Use ${s.name} by default`} checked={s.isDefault} onChange={(e) => patch(s, { isDefault: e.target.checked })} /></td>
              <td className={`${td} text-right`}>
                <Button size="sm" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => setDraft({ ...s })}><Pencil className="size-3.5" /></Button>
                {s.isCustom && (
                  <Button size="sm" variant="ghost" aria-label={`Delete ${s.name}`}
                    onClick={() => confirm(`Delete the size ${s.name}?`) && api(`/api/sizes/${s.id}`, { method: "DELETE" }).then(reload, (e) => toast.error(e.message))}>
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft?.id ? "Edit stone size" : "Add stone size"}
        footer={<><Button onClick={() => setDraft(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={async () => { setBusy(true); await save("sizes", draft!, () => { setDraft(null); reload(); }); setBusy(false); }}>Save size</Button></>}>
        {draft && (
          <div className="space-y-4">
            <Field label="Name"><Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="SS8" maxLength={30} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Diameter" hint="Measured across the stone."><NumberInput value={draft.diameterMm} onChange={(v) => setDraft({ ...draft, diameterMm: v })} min={0.3} max={50} step={0.1} suffix="mm" /></Field>
              <Field label="Clearance" hint="Gap kept to the next stone."><NumberInput value={draft.clearanceMm} onChange={(v) => setDraft({ ...draft, clearanceMm: v })} min={0} max={10} step={0.05} suffix="mm" /></Field>
            </div>
            <p className="tabular rounded-md bg-sunken px-3 py-2 text-xs text-ink-soft">
              Two of these stones side by side sit {Number((draft.diameterMm + draft.clearanceMm).toFixed(3))} mm apart, centre to centre.
            </p>
            <Toggle label="Enabled" hint="Disabled sizes are hidden when setting up a design." checked={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} />
            <Toggle label="Selected by default in new designs" checked={draft.isDefault} onChange={(v) => setDraft({ ...draft, isDefault: v })} />
          </div>
        )}
      </Modal>
    </Card>
  );
}

function ColorGrid({ colors, reload }: { colors: ColorRecord[]; reload: () => void }) {
  const [draft, setDraft] = useState<ColorDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const hex = draft ? normalizeHex(draft.hex) : null;
  const rgb = hex ? hexToRgb(hex) : { r: 0, g: 0, b: 0 };
  const setRgb = (k: "r" | "g" | "b", v: number) => draft && setDraft({ ...draft, hex: rgbToHex({ ...rgb, [k]: Math.max(0, Math.min(255, Math.round(v))) }) });
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <p className="text-xs text-ink-faint">Image colours are matched to the nearest colour here. Pick swatches close to how your stones really look.</p>
        <Button size="sm" variant="primary" onClick={() => setDraft({ name: "", hex: "#7a3fb8", label: "", enabled: true })}><Plus className="size-3.5" /> Add colour</Button>
      </div>
      <div className="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-3">
        {colors.map((c) => (
          <div key={c.id} className="flex items-center gap-3 bg-surface px-4 py-3">
            <Swatch hex={c.hex} size={30} />
            <div className="min-w-0 flex-1">
              <p className={`truncate text-sm font-medium ${c.enabled ? "" : "text-ink-faint line-through"}`}>{c.name}</p>
              <p className="tabular text-xs text-ink-faint">{c.hex.toUpperCase()}{c.label ? ` · ${c.label}` : ""}</p>
            </div>
            <input type="checkbox" aria-label={`Enable ${c.name}`} title="Enabled" checked={c.enabled}
              onChange={(e) => api(`/api/colors/${c.id}`, { method: "PATCH", json: { enabled: e.target.checked } }).then(reload, (err) => toast.error(err.message))} />
            <Button size="sm" variant="ghost" aria-label={`Edit ${c.name}`} onClick={() => setDraft({ id: c.id, name: c.name, hex: c.hex, label: c.label ?? "", enabled: c.enabled })}><Pencil className="size-3.5" /></Button>
            <Button size="sm" variant="ghost" aria-label={`Delete ${c.name}`}
              onClick={() => confirm(`Delete the colour ${c.name}?`) && api(`/api/colors/${c.id}`, { method: "DELETE" }).then(reload, (e) => toast.error(e.message))}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
      </div>
      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft?.id ? "Edit colour" : "Add colour"}
        footer={<><Button onClick={() => setDraft(null)}>Cancel</Button><Button variant="primary" busy={busy} disabled={!hex} onClick={async () => { setBusy(true); await save("colors", { ...draft!, label: draft!.label || null }, () => { setDraft(null); reload(); }); setBusy(false); }}>Save colour</Button></>}>
        {draft && (
          <div className="space-y-4">
            <Field label="Colour name"><Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Emerald" maxLength={60} /></Field>
            <Field label="Your own label (optional)" hint="For example a supplier code or drawer number."><Input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} maxLength={60} /></Field>
            <div className="flex items-end gap-3">
              <input type="color" aria-label="Pick colour" value={hex ?? "#000000"} onChange={(e) => setDraft({ ...draft, hex: e.target.value })} className="h-9 w-12 cursor-pointer rounded border border-line-strong bg-surface p-0.5" />
              <Field label="HEX" className="w-28" error={hex ? null : "Like #c8102e"}><Input value={draft.hex} onChange={(e) => setDraft({ ...draft, hex: e.target.value })} /></Field>
              {(["r", "g", "b"] as const).map((k) => (
                <Field key={k} label={k.toUpperCase()} className="w-16"><NumberInput value={rgb[k]} onChange={(v) => setRgb(k, v)} min={0} max={255} step={1} /></Field>
              ))}
            </div>
            <Toggle label="Enabled" hint="Disabled colours are hidden when setting up a design." checked={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} />
          </div>
        )}
      </Modal>
    </Card>
  );
}

export default function LibraryPage() {
  const lib = useLibrary();
  const [tab, setTab] = useState<"sizes" | "colors">("sizes");
  return (
    <>
      <PageHeader title="Stone Library" description="The stone sizes and colours you work with. Every design draws from this library." />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ id: "sizes", label: `Sizes${lib.sizes ? ` (${lib.sizes.length})` : ""}` }, { id: "colors", label: `Colours${lib.colors ? ` (${lib.colors.length})` : ""}` }]} /></div>
      {lib.error && <ErrorNote onRetry={lib.reload}>{lib.error}</ErrorNote>}
      {lib.loading && <Spinner />}
      {tab === "sizes" && lib.sizes && <SizeTable sizes={lib.sizes} reload={lib.reload} />}
      {tab === "colors" && lib.colors && <ColorGrid colors={lib.colors} reload={lib.reload} />}
      <div className="mt-4"><Notice tone="info">Sizes and colours that are used in a saved design or in inventory cannot be deleted. Disable them instead.</Notice></div>
    </>
  );
}
