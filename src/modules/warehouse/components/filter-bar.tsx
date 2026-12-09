"use client";

import { useRouter } from "next/navigation";
import { Field, Select } from "@/ui";
import type { Option } from "../types";
import { hrefWith } from "./href";

/** סינון לפי סניף ולפי מחלקה. כל בחירה היא כתובת, כך שאפשר לשתף ולחזור אליה. */
export function FilterBar({
  path,
  stores,
  departments,
  storeId,
  departmentId,
  keep,
}: {
  path: string;
  /** ריק = אין בחירת סניף (מנהל רואה ממילא רק את שלו). */
  stores: Option[];
  departments: Option[];
  storeId: number | null;
  departmentId: number | null;
  /** פרמטרים שנשמרים בכתובת בזמן שינוי הסינון. */
  keep?: Record<string, string | number | null | undefined | false>;
}) {
  const router = useRouter();
  const go = (next: { store?: string; dept?: string }) =>
    router.push(
      hrefWith(path, {
        ...keep,
        store: next.store ?? storeId,
        dept: next.dept ?? departmentId,
      }),
    );

  return (
    <div className="grid max-w-prose grid-cols-2 gap-3">
      {stores.length > 0 ? (
        <Field label="סניף">
          <Select value={storeId ?? ""} onChange={(e) => go({ store: e.target.value })}>
            <option value="">כל הסניפים</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {departments.length > 0 ? (
        <Field label="מחלקה">
          <Select value={departmentId ?? ""} onChange={(e) => go({ dept: e.target.value })}>
            <option value="">כל המחלקות</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
    </div>
  );
}
