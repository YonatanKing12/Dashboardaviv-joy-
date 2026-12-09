"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { moduleForPath, type ModuleKey } from "@/lib/auth/permissions";
import { cx } from "@/lib/cx";
import { Sheet } from "@/ui/dialog";
import { MODULE_ICONS, MoreIcon } from "@/ui/icons";
import { BrandMark } from "./brand";

/** פריט ניווט. הרשימה מגיעה מהשרת, מ-modulesFor(role): רק מה שהתפקיד רשאי לראות. */
export type NavItem = { key: ModuleKey; path: string; label: string };

/** בטלפון: עד חמישה יעדים. כשיש יותר, ארבעה ועוד "עוד". */
const MAX_BOTTOM_ITEMS = 5;

function useActiveKey(pathOverride?: string): ModuleKey | null {
  const pathname = usePathname();
  return moduleForPath(pathOverride ?? pathname)?.key ?? null;
}

type NavProps = {
  items: NavItem[];
  /** רק לתצוגה המקדימה ב-/dev: מסמן מסך פעיל בלי לנווט אליו. */
  pathOverride?: string;
};

export function SideRail({ items, pathOverride }: NavProps) {
  const activeKey = useActiveKey(pathOverride);

  return (
    <nav
      aria-label="ניווט ראשי"
      className="fixed inset-y-0 start-0 z-30 hidden w-rail flex-col items-center gap-1 overflow-y-auto border-e border-line bg-bg py-4 md:flex"
    >
      <Link href="/" aria-label="Compass, למסך הבית" className="mb-4 grid size-11 place-items-center rounded-full">
        <BrandMark />
      </Link>
      {items.map((item) => {
        const Icon = MODULE_ICONS[item.key];
        const active = item.key === activeKey;
        return (
          <Link
            key={item.key}
            href={item.path}
            aria-current={active ? "page" : undefined}
            className={cx(
              "group relative flex w-[4.5rem] flex-col items-center gap-1 rounded-md py-2.5 text-xs transition-colors duration-(--duration-fast)",
              active ? "bg-sunken font-bold text-ink" : "font-medium text-ink-muted hover:bg-sunken hover:text-ink",
            )}
          >
            <Icon className="size-[1.375rem]" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function BottomNav({ items, pathOverride }: NavProps) {
  const activeKey = useActiveKey(pathOverride);
  const [moreOpen, setMoreOpen] = useState(false);

  // יעד אחד בלבד (סוכן בפורטל): אין בין מה לנווט.
  if (items.length <= 1) return null;

  const overflow = items.length > MAX_BOTTOM_ITEMS;
  const visible = overflow ? items.slice(0, MAX_BOTTOM_ITEMS - 1) : items;
  const rest = overflow ? items.slice(MAX_BOTTOM_ITEMS - 1) : [];
  const activeInRest = rest.some((item) => item.key === activeKey);

  const itemClass = (active: boolean) =>
    cx(
      "relative flex h-bottom-nav min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-xs transition-colors duration-(--duration-fast)",
      "focus-visible:-outline-offset-4",
      active ? "font-bold text-ink" : "font-medium text-ink-muted",
    );

  const marker = (active: boolean) =>
    active ? <span aria-hidden="true" className="absolute top-0 h-0.5 w-8 rounded-full bg-accent" /> : null;

  return (
    <>
      <nav
        aria-label="ניווט ראשי"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg md:hidden"
      >
        <ul className="flex">
          {visible.map((item) => {
            const Icon = MODULE_ICONS[item.key];
            const active = item.key === activeKey;
            return (
              <li key={item.key} className="flex min-w-0 flex-1">
                <Link href={item.path} aria-current={active ? "page" : undefined} className={itemClass(active)}>
                  {marker(active)}
                  <Icon className="size-6" />
                  <span className="max-w-full truncate px-1">{item.label}</span>
                </Link>
              </li>
            );
          })}
          {overflow ? (
            <li className="flex min-w-0 flex-1">
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen(true)}
                className={itemClass(activeInRest)}
              >
                {marker(activeInRest)}
                <MoreIcon className="size-6" />
                <span>עוד</span>
              </button>
            </li>
          ) : null}
        </ul>
      </nav>

      {overflow ? (
        <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="עוד מסכים">
          <ul className="-mx-2 flex flex-col">
            {rest.map((item) => {
              const Icon = MODULE_ICONS[item.key];
              const active = item.key === activeKey;
              return (
                <li key={item.key}>
                  <Link
                    href={item.path}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMoreOpen(false)}
                    className={cx(
                      "flex min-h-13 items-center gap-4 rounded-md px-3 text-base",
                      active ? "bg-sunken font-bold text-ink" : "font-medium text-ink hover:bg-sunken",
                    )}
                  >
                    <Icon className="size-6 text-ink-muted" />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Sheet>
      ) : null}
    </>
  );
}
