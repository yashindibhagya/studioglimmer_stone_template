"use client";
import { Printer } from "lucide-react";
import { useState } from "react";
import { calibrationScale, type UserSettings } from "@/core/project";
import { Button, Card, CardHeader, ErrorNote, Field, Input, Notice, NumberInput, PageHeader, Select, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { downloadBlob } from "@/lib/image-client";
import { useSettings } from "@/lib/library";
import { toast } from "@/lib/toast";

export default function SettingsPage() {
  const { settings, error } = useSettings();
  // Edits live on top of the saved settings until they are saved.
  const [edited, setDraft] = useState<UserSettings | null>(null);
  const draft = edited ?? settings;
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const res = await api<{ settings: UserSettings }>("/api/settings", { method: "PUT", json: draft });
      setDraft(res.settings);
      toast.success("Settings saved.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function printCalibration() {
    try {
      const { buildCalibrationPdf } = await import("@/core/export/pdf");
      downloadBlob(new Blob([(await buildCalibrationPdf(draft?.pageSize)) as BlobPart], { type: "application/pdf" }), "glimmer-studio-calibration.pdf");
    } catch {
      toast.error("The calibration page could not be created.");
    }
  }

  const scale = draft ? calibrationScale(draft) : { scaleX: 1, scaleY: 1 };
  const calibrated = Math.abs(scale.scaleX - 1) > 1e-6 || Math.abs(scale.scaleY - 1) > 1e-6;

  return (
    <>
      <PageHeader title="Settings" description="Defaults for new designs, money and printing." actions={<Button variant="primary" busy={busy} disabled={!draft} onClick={save}>Save settings</Button>} />
      {error && <ErrorNote>{error}</ErrorNote>}
      {!draft && !error && <Spinner />}
      {draft && (
        <div className="grid max-w-3xl gap-5">
          <Card>
            <CardHeader title="Defaults" description="Used when you start a new design. Each design can override them." />
            <div className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
              <Field label="Currency" hint="3-letter code"><Input value={draft.currency} maxLength={3} onChange={(e) => setDraft({ ...draft, currency: e.target.value.toUpperCase() })} /></Field>
              <Field label="Wastage"><NumberInput value={draft.wastagePercent} onChange={(v) => setDraft({ ...draft, wastagePercent: v })} min={0} max={100} step={1} suffix="%" /></Field>
              <Field label="Measurement unit">
                <Select value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value as UserSettings["unit"] })}>
                  <option value="mm">Millimetres</option><option value="cm">Centimetres</option><option value="in">Inches</option>
                </Select>
              </Field>
              <Field label="Paper size">
                <Select value={draft.pageSize} onChange={(e) => setDraft({ ...draft, pageSize: e.target.value as UserSettings["pageSize"] })}>
                  <option value="A4">A4</option><option value="A3">A3</option><option value="Letter">Letter</option>
                </Select>
              </Field>
            </div>
          </Card>
          <Card>
            <CardHeader title="Print calibration" description="Check that your printer prints at true size, and correct it if it does not."
              action={<Button size="sm" onClick={printCalibration}><Printer className="size-3.5" /> Calibration page</Button>} />
            <div className="space-y-4 p-4">
              <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-soft">
                <li>Download the calibration page and print it at 100% (“Actual size”).</li>
                <li>Measure the printed square with a ruler. It should be 100 mm on each side.</li>
                <li>Enter what you measured. Templates will be scaled to compensate.</li>
              </ol>
              <div className="grid max-w-sm grid-cols-2 gap-4">
                <Field label="Measured width"><NumberInput value={draft.calibration.measuredWidthMm} onChange={(v) => setDraft({ ...draft, calibration: { ...draft.calibration, measuredWidthMm: v } })} min={51} max={199} step={0.1} suffix="mm" /></Field>
                <Field label="Measured height"><NumberInput value={draft.calibration.measuredHeightMm} onChange={(v) => setDraft({ ...draft, calibration: { ...draft.calibration, measuredHeightMm: v } })} min={51} max={199} step={0.1} suffix="mm" /></Field>
              </div>
              <Notice tone="info">
                {calibrated
                  ? `PDF templates are scaled by ${(scale.scaleX * 100).toFixed(2)}% across and ${(scale.scaleY * 100).toFixed(2)}% down.`
                  : "No correction is applied: the printer is assumed to print at true size."}
              </Notice>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
