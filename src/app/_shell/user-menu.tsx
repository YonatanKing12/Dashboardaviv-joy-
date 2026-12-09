"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ROLE_LABELS, type Role } from "@/lib/auth/roles";
import { LogoutIcon } from "@/ui/icons";
import { ThemeToggle } from "@/ui/theme";

type UserMenuProps = {
  name: string;
  email: string | null;
  role: Role;
  /** פעולת השרת של ההתנתקות. */
  signOutAction: () => Promise<void>;
};

export function UserMenu({ name, email, role, signOutAction }: UserMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const initial = name.trim().charAt(0) || "?";

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`תפריט משתמש: ${name}`}
        onClick={() => setOpen((value) => !value)}
        className="grid size-11 place-items-center rounded-full"
      >
        <span className="grid size-9 place-items-center rounded-full bg-sunken text-sm font-bold text-ink">
          {initial}
        </span>
      </button>

      {open ? (
        <div
          id={panelId}
          className="absolute end-0 top-full z-40 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-line bg-surface p-4 shadow-float"
        >
          <p className="truncate font-bold text-ink">{name}</p>
          <p className="text-sm text-ink-muted">{ROLE_LABELS[role]}</p>
          {email ? (
            <p className="mt-0.5 truncate text-start text-xs text-ink-faint" dir="ltr">
              {email}
            </p>
          ) : null}

          <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-4">
            <span className="text-sm text-ink-muted">ערכת צבעים</span>
            <ThemeToggle />
          </div>

          <form action={signOutAction} className="mt-3 border-t border-line pt-2">
            <button
              type="submit"
              className="-mx-2 flex min-h-touch w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 text-start font-medium text-ink hover:bg-sunken"
            >
              <LogoutIcon className="size-5 text-ink-muted" />
              התנתקות
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
