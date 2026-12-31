"use client";
import clsx from "clsx";
import { BarChart3, Boxes, FolderOpen, Gem, LayoutDashboard, PenTool, PlusCircle, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Toaster } from "./ui";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, match: (p: string) => p === "/" },
  { href: "/projects/new", label: "New Design", icon: PlusCircle, match: (p: string) => p === "/projects/new" || /\/setup$/.test(p) },
  { href: "/editor", label: "Design Editor", icon: PenTool, match: (p: string) => p === "/editor" || /\/editor$/.test(p) },
  { href: "/projects", label: "My Projects", icon: FolderOpen, match: (p: string) => p === "/projects" },
  { href: "/library", label: "Stone Library", icon: Gem, match: (p: string) => p.startsWith("/library") },
  { href: "/inventory", label: "Inventory", icon: Boxes, match: (p: string) => p.startsWith("/inventory") },
  { href: "/reports", label: "Production Reports", icon: BarChart3, match: (p: string) => p.startsWith("/reports") || /\/report$/.test(p) },
  { href: "/settings", label: "Settings", icon: Settings, match: (p: string) => p.startsWith("/settings") },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const fullBleed = /^\/projects\/[^/]+\/editor$/.test(pathname);
  return (
    <div className="flex h-dvh">
      <aside className={clsx("flex shrink-0 flex-col border-r border-line bg-surface", fullBleed ? "w-14" : "w-14 lg:w-56")}>
        <Link href="/" className="flex h-14 items-center gap-2.5 border-b border-line px-4">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-ink text-white">
            <Gem className="size-3.5" aria-hidden />
          </span>
          <span className={clsx("text-sm font-semibold tracking-tight", fullBleed ? "hidden" : "hidden lg:block")}>Glimmer Studio</span>
        </Link>
        <nav className="flex-1 space-y-0.5 p-2" aria-label="Main">
          {NAV.map((item) => {
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-current={active ? "page" : undefined}
                className={clsx(
                  "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors",
                  active ? "bg-sunken font-medium text-ink" : "text-ink-soft hover:bg-sunken hover:text-ink",
                )}
              >
                <item.icon className="size-4 shrink-0" aria-hidden />
                <span className={clsx(fullBleed ? "hidden" : "hidden lg:block")}>{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <p className={clsx("border-t border-line p-4 text-[11px] leading-snug text-ink-faint", fullBleed ? "hidden" : "hidden lg:block")}>
          From image to exact rhinestone placement.
        </p>
      </aside>
      <main className={clsx("min-w-0 flex-1", fullBleed ? "overflow-hidden" : "overflow-y-auto")}>
        {fullBleed ? children : <div className="mx-auto max-w-6xl px-6 py-7">{children}</div>}
      </main>
      <Toaster />
    </div>
  );
}
