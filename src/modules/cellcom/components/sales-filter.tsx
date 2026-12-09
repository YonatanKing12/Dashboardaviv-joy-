import { Button, Field, Select } from "@/ui";
import type { Named } from "../types";

type Props = {
  /** הכתובת שהטופס שולח אליה (GET). */
  action: string;
  /** שדות נסתרים שנשמרים בכתובת (למשל view בתצוגה המקדימה). */
  hidden?: Record<string, string>;
  months: Array<{ key: string; label: string }>;
  /** ריק למנהל: הוא רואה רק את הסניף שלו. */
  branches: Named[];
  employees: Named[];
  value: { month: string; storeId: number | null; employeeId: number | null };
};

/** סינון לפי חודש, סניף וסוכן. טופס GET רגיל: עובד בלי JavaScript, והכתובת ניתנת לשיתוף. */
export function SalesFilter({ action, hidden, months, branches, employees, value }: Props) {
  return (
    <form action={action} method="get" className="grid grid-cols-2 items-end gap-3 md:flex md:flex-wrap">
      {Object.entries(hidden ?? {}).map(([name, v]) => (
        <input key={name} type="hidden" name={name} value={v} />
      ))}
      <Field label="חודש" className="md:w-44">
        <Select name="month" defaultValue={value.month}>
          {months.map((m) => (
            <option key={m.key} value={m.key}>
              {m.label}
            </option>
          ))}
        </Select>
      </Field>
      {branches.length > 1 ? (
        <Field label="סניף" className="md:w-44">
          <Select name="store" defaultValue={value.storeId ?? ""}>
            <option value="">כל הסניפים</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <Field label="סוכן" className="md:w-52">
        <Select name="agent" defaultValue={value.employeeId ?? ""}>
          <option value="">כל הסוכנים</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </Select>
      </Field>
      <Button type="submit">הצגה</Button>
    </form>
  );
}
