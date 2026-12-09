"use client";

import { useEffect, useSyncExternalStore } from "react";
import { cx } from "@/lib/cx";
import { MonitorIcon, MoonIcon, SunIcon } from "./icons";
import { THEME_STORAGE_KEY, type ThemePreference } from "./theme-script";

const CHANGE_EVENT = "compass-theme-change";

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}

function applyPreference(preference: ThemePreference) {
  const dark =
    preference === "dark" ||
    (preference === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function setPreference(preference: ThemePreference) {
  try {
    if (preference === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // אחסון חסום (גלישה פרטית): הבחירה תחזיק עד סגירת הדף.
  }
  applyPreference(preference);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

const OPTIONS: Array<{ value: ThemePreference; label: string; Icon: typeof SunIcon }> = [
  { value: "system", label: "לפי המכשיר", Icon: MonitorIcon },
  { value: "light", label: "בהיר", Icon: SunIcon },
  { value: "dark", label: "כהה", Icon: MoonIcon },
];

/** מתג ערכת הצבעים: לפי המכשיר, בהיר או כהה. */
export function ThemeToggle({ className }: { className?: string }) {
  const preference = useSyncExternalStore<ThemePreference>(subscribe, readPreference, () => "system");

  // כשהבחירה היא "לפי המכשיר", עוקבים אחרי שינוי בהעדפת המכשיר.
  useEffect(() => {
    if (preference !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyPreference("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [preference]);

  return (
    <div
      role="radiogroup"
      aria-label="ערכת צבעים"
      className={cx("inline-flex rounded-full bg-sunken p-0.5", className)}
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const selected = preference === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            title={label}
            onClick={() => setPreference(value)}
            className={cx(
              "grid size-10 place-items-center rounded-full transition-colors duration-(--duration-fast)",
              selected ? "bg-surface text-ink ring-1 ring-line-strong" : "text-ink-faint hover:text-ink",
            )}
          >
            <Icon className="size-[1.125rem]" />
          </button>
        );
      })}
    </div>
  );
}
