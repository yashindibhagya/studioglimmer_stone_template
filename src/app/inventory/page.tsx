"use client";
import { ArrowDownToLine, Pencil, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { useState } from "react";
import { formatMoney } from "@/core/cost";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorNote, Field, Input, Modal, NumberInput, PageHeader, Select, Spinner, Swatch, td, th } from "@/components/ui";
import { api } from "@/lib/api";
import { useInventory, useLibrary, useSettings, type InventoryRecord } from "@/lib/library";
import { toast } from "@/lib/toast";

interface NewLine { stoneSizeId: string; stoneColorId: string; availableQuantity: number; unitCost: number; packQuantity: number; supplier: string }
type Movement = { item: InventoryRecord; type: "PURCHASE" | "PRODUCTION" | "ADJUSTMENT"; quantity: number; reference: string };

const TYPE_LABEL = { PURCHASE: "Purchase", PRODUCTION: "Production", ADJUSTMENT: "Adjustment" } as const;

export default function InventoryPage() {
  const inv = useInventory();
  const lib = useLibrary();
  const { settings } = useSettings();
  const currency = settings?.currency ?? "LKR";
  const [adding, setAdding] = useState<NewLine | null>(null);
  const [editing, setEditing] = useState<InventoryRecord | null>(null);
  const [movement, setMovement] = useState<Movement | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>, done: string, close: () => void) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      close();
      await inv.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const stockValue = (inv.items ?? []).reduce((s, i) => s + i.availableQuantity * i.unitCost, 0);
  const canAdd = !!lib.sizes?.length && !!lib.colors?.length;

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Stones on hand by colour and size. Stock changes only through the purchases, production use and adjustments you record."
        actions={<Button variant="primary" disabled={!canAdd} onClick={() => setAdding({ stoneSizeId: lib.sizes![0].id, stoneColorId: lib.colors![0].id, availableQuantity: 0, unitCost: 0, packQuantity: 144, supplier: "" })}><Plus className="size-4" /> Add stock line</Button>}
      />
      {inv.error && <ErrorNote onRetry={inv.reload}>{inv.error}</ErrorNote>}
      {inv.loading && <Spinner />}
      {inv.items && inv.items.length === 0 && (
        <EmptyState title="No stock recorded yet">Add a line for each colour and size you keep, so designs can be checked against what you have.</EmptyState>
      )}
      {inv.items && inv.items.length > 0 && (
        <div className="space-y-6">
          <div className="grid grid-cols-3 gap-3">
            {[["Stock lines", inv.items.length.toLocaleString("en")], ["Stones on hand", inv.items.reduce((s, i) => s + i.availableQuantity, 0).toLocaleString("en")], ["Stock value", formatMoney(stockValue, currency)]].map(([k, v]) => (
              <Card key={k} className="px-4 py-3.5"><p className="text-xs text-ink-faint">{k}</p><p className="tabular mt-1 text-xl font-semibold tracking-tight">{v}</p></Card>
            ))}
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full">
              <thead><tr className="border-b border-line"><th className={th}>Colour</th><th className={th}>Size</th><th className={`${th} text-right`}>Available</th><th className={`${th} text-right`}>Unit cost</th><th className={`${th} text-right`}>Pack</th><th className={th}>Supplier</th><th className={th} /></tr></thead>
              <tbody>
                {inv.items.map((i) => (
                  <tr key={i.id} className="border-b border-line last:border-0">
                    <td className={td}><span className="flex items-center gap-2"><Swatch hex={i.color.hex} />{i.color.name}</span></td>
                    <td className={td}>{i.size.name} <span className="text-ink-faint">· {i.size.diameterMm} mm</span></td>
                    <td className={`${td} tabular text-right font-medium`}>{i.availableQuantity.toLocaleString("en")}</td>
                    <td className={`${td} tabular text-right`}>{i.unitCost > 0 ? formatMoney(i.unitCost, currency) : <span className="text-ink-faint">Not set</span>}</td>
                    <td className={`${td} tabular text-right`}>{i.packQuantity.toLocaleString("en")}</td>
                    <td className={`${td} text-ink-soft`}>{i.supplier || "—"}</td>
                    <td className={`${td} whitespace-nowrap text-right`}>
                      <Button size="sm" onClick={() => setMovement({ item: i, type: "PURCHASE", quantity: i.packQuantity, reference: "" })}><ArrowDownToLine className="size-3.5" /> Record</Button>{" "}
                      <Button size="sm" variant="ghost" aria-label="Edit line" onClick={() => setEditing({ ...i })}><Pencil className="size-3.5" /></Button>
                      <Button size="sm" variant="ghost" aria-label="Delete line"
                        onClick={() => confirm(`Delete ${i.color.name} ${i.size.name} and its history from inventory?`) && run(() => api(`/api/inventory/${i.id}`, { method: "DELETE" }), "Stock line deleted.", () => {})}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card>
            <CardHeader title="Stock history" description="The latest 100 purchases, production uses and adjustments." />
            {inv.transactions.length === 0 ? <p className="px-4 py-6 text-sm text-ink-faint">Nothing recorded yet.</p> : (
              <table className="w-full">
                <thead><tr className="border-b border-line"><th className={th}>Date</th><th className={th}>Type</th><th className={th}>Stone</th><th className={`${th} text-right`}>Change</th><th className={th}>Reference</th></tr></thead>
                <tbody>
                  {inv.transactions.map((t) => (
                    <tr key={t.id} className="border-b border-line last:border-0">
                      <td className={`${td} tabular text-ink-soft`}>{new Date(t.createdAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</td>
                      <td className={td}><Badge tone={t.type === "PURCHASE" ? "good" : t.type === "PRODUCTION" ? "accent" : "neutral"}>{TYPE_LABEL[t.type]}</Badge></td>
                      <td className={td}><span className="flex items-center gap-2"><Swatch hex={t.inventory.color.hex} size={12} />{t.inventory.color.name} {t.inventory.size.name}</span></td>
                      <td className={`${td} tabular text-right font-medium ${t.quantity < 0 ? "text-bad" : "text-good"}`}>{t.quantity > 0 ? "+" : "−"}{Math.abs(t.quantity).toLocaleString("en")}</td>
                      <td className={`${td} text-ink-soft`}>{t.reference || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      )}

      <Modal open={!!adding} onClose={() => setAdding(null)} title="Add stock line"
        footer={<><Button onClick={() => setAdding(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={() => run(() => api("/api/inventory", { json: adding }), "Stock line added.", () => setAdding(null))}>Add line</Button></>}>
        {adding && lib.sizes && lib.colors && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Colour"><Select value={adding.stoneColorId} onChange={(e) => setAdding({ ...adding, stoneColorId: e.target.value })}>{lib.colors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Size"><Select value={adding.stoneSizeId} onChange={(e) => setAdding({ ...adding, stoneSizeId: e.target.value })}>{lib.sizes.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.diameterMm} mm)</option>)}</Select></Field>
            <Field label="Quantity on hand"><NumberInput value={adding.availableQuantity} onChange={(v) => setAdding({ ...adding, availableQuantity: Math.round(v) })} min={0} step={1} /></Field>
            <Field label={`Cost per stone (${currency})`}><NumberInput value={adding.unitCost} onChange={(v) => setAdding({ ...adding, unitCost: v })} min={0} step={0.01} /></Field>
            <Field label="Stones per pack" hint="Used to round purchases up to whole packs."><NumberInput value={adding.packQuantity} onChange={(v) => setAdding({ ...adding, packQuantity: Math.max(1, Math.round(v)) })} min={1} step={1} /></Field>
            <Field label="Supplier"><Input value={adding.supplier} onChange={(e) => setAdding({ ...adding, supplier: e.target.value })} maxLength={120} /></Field>
          </div>
        )}
      </Modal>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing ? `${editing.color.name} ${editing.size.name}` : ""}
        footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={() => run(() => api(`/api/inventory/${editing!.id}`, { method: "PATCH", json: { unitCost: editing!.unitCost, packQuantity: editing!.packQuantity, supplier: editing!.supplier } }), "Saved.", () => setEditing(null))}>Save</Button></>}>
        {editing && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label={`Cost per stone (${currency})`}><NumberInput value={editing.unitCost} onChange={(v) => setEditing({ ...editing, unitCost: v })} min={0} step={0.01} /></Field>
              <Field label="Stones per pack"><NumberInput value={editing.packQuantity} onChange={(v) => setEditing({ ...editing, packQuantity: Math.max(1, Math.round(v)) })} min={1} step={1} /></Field>
            </div>
            <Field label="Supplier"><Input value={editing.supplier} onChange={(e) => setEditing({ ...editing, supplier: e.target.value })} maxLength={120} /></Field>
            <p className="flex items-center gap-1.5 text-xs text-ink-faint"><SlidersHorizontal className="size-3.5" /> To change the quantity, use Record on the stock line.</p>
          </div>
        )}
      </Modal>

      <Modal open={!!movement} onClose={() => setMovement(null)} title={movement ? `Record stock: ${movement.item.color.name} ${movement.item.size.name}` : ""}
        footer={<><Button onClick={() => setMovement(null)}>Cancel</Button><Button variant="primary" busy={busy} onClick={() => run(() => api(`/api/inventory/${movement!.item.id}/transactions`, { json: { type: movement!.type, quantity: movement!.quantity, reference: movement!.reference } }), "Stock updated.", () => setMovement(null))}>Record</Button></>}>
        {movement && (
          <div className="space-y-3">
            <p className="tabular text-sm text-ink-soft">Currently in stock: <strong className="text-ink">{movement.item.availableQuantity.toLocaleString("en")}</strong></p>
            <Field label="What happened?">
              <Select value={movement.type} onChange={(e) => setMovement({ ...movement, type: e.target.value as Movement["type"] })}>
                <option value="PURCHASE">Purchase: stones bought (adds to stock)</option>
                <option value="PRODUCTION">Production: stones used (takes from stock)</option>
                <option value="ADJUSTMENT">Adjustment: correct a count (+ or −)</option>
              </Select>
            </Field>
            <Field label="Quantity" hint={movement.type === "ADJUSTMENT" ? "Use a negative number to reduce stock." : undefined}>
              <NumberInput value={movement.quantity} onChange={(v) => setMovement({ ...movement, quantity: Math.round(v) })} step={1} min={movement.type === "ADJUSTMENT" ? undefined : 1} />
            </Field>
            <Field label="Reference (optional)" hint="Invoice number, order or reason."><Input value={movement.reference} onChange={(e) => setMovement({ ...movement, reference: e.target.value })} maxLength={200} /></Field>
          </div>
        )}
      </Modal>
    </>
  );
}
