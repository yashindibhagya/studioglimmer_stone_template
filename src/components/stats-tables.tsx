"use client";
import type { DesignStats } from "@/core/stats";
import { Swatch, td, th } from "./ui";

const n = (v: number) => v.toLocaleString("en");
const pct = (v: number) => `${v.toFixed(1)}%`;

export function StatTiles({ stats }: { stats: DesignStats }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {[["Total stones", n(stats.total)], ["Colours", n(stats.colorCount)], ["Sizes", n(stats.sizeCount)], [`To buy (+${stats.wastagePercent}%)`, n(stats.purchaseTotal)]].map(([k, v]) => (
        <div key={k} className="rounded-lg border border-line bg-surface px-3.5 py-3">
          <p className="text-xs text-ink-faint">{k}</p>
          <p className="tabular mt-0.5 text-xl font-semibold tracking-tight">{v}</p>
        </div>
      ))}
    </div>
  );
}

function Bar({ percent, hex }: { percent: number; hex?: string }) {
  return (
    <span className="block h-1.5 w-20 overflow-hidden rounded-full bg-sunken">
      <span className="block h-full rounded-full" style={{ width: `${Math.max(2, percent)}%`, background: hex && hex !== "#ffffff" ? hex : "#1b1a18", outline: "1px solid rgb(0 0 0 / 0.08)" }} />
    </span>
  );
}

export function ColorTable({ stats }: { stats: DesignStats }) {
  return (
    <table className="w-full">
      <thead><tr className="border-b border-line"><th className={th}>Colour</th><th className={`${th} text-right`}>Stones</th><th className={`${th} text-right`}>Share</th><th className={th} /></tr></thead>
      <tbody>
        {stats.byColor.map((r) => (
          <tr key={r.id} className="border-b border-line last:border-0">
            <td className={td}><span className="flex items-center gap-2"><Swatch hex={r.hex} />{r.name}</span></td>
            <td className={`${td} tabular text-right font-medium`}>{n(r.count)}</td>
            <td className={`${td} tabular text-right text-ink-soft`}>{pct(r.percent)}</td>
            <td className={td}><Bar percent={r.percent} hex={r.hex} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function SizeTable({ stats }: { stats: DesignStats }) {
  return (
    <table className="w-full">
      <thead><tr className="border-b border-line"><th className={th}>Size</th><th className={`${th} text-right`}>Diameter</th><th className={`${th} text-right`}>Stones</th><th className={`${th} text-right`}>Share</th><th className={th} /></tr></thead>
      <tbody>
        {stats.bySize.map((r) => (
          <tr key={r.id} className="border-b border-line last:border-0">
            <td className={`${td} font-medium`}>{r.name}</td>
            <td className={`${td} tabular text-right text-ink-soft`}>{r.diameterMm} mm</td>
            <td className={`${td} tabular text-right font-medium`}>{n(r.count)}</td>
            <td className={`${td} tabular text-right text-ink-soft`}>{pct(r.percent)}</td>
            <td className={td}><Bar percent={r.percent} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ComboTable({ stats }: { stats: DesignStats }) {
  return (
    <table className="w-full">
      <thead><tr className="border-b border-line"><th className={th}>Colour</th><th className={th}>Size</th><th className={`${th} text-right`}>Stones</th><th className={`${th} text-right`}>Share</th><th className={`${th} text-right`}>To buy (+{stats.wastagePercent}%)</th></tr></thead>
      <tbody>
        {stats.byCombo.map((r) => (
          <tr key={`${r.colorId}|${r.sizeId}`} className="border-b border-line">
            <td className={td}><span className="flex items-center gap-2"><Swatch hex={r.hex} />{r.colorName}</span></td>
            <td className={td}>{r.sizeName}</td>
            <td className={`${td} tabular text-right font-medium`}>{n(r.count)}</td>
            <td className={`${td} tabular text-right text-ink-soft`}>{pct(r.percent)}</td>
            <td className={`${td} tabular text-right`}>{n(r.purchase)}</td>
          </tr>
        ))}
        <tr className="font-semibold">
          <td className={td} colSpan={2}>Total</td>
          <td className={`${td} tabular text-right`}>{n(stats.total)}</td>
          <td className={`${td} tabular text-right`}>{stats.total ? "100.0%" : "0.0%"}</td>
          <td className={`${td} tabular text-right`}>{n(stats.purchaseTotal)}</td>
        </tr>
      </tbody>
    </table>
  );
}
