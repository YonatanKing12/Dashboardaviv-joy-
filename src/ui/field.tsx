import {
  cloneElement,
  useId,
  type InputHTMLAttributes,
  type ReactElement,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { cx } from "@/lib/cx";

const CONTROL =
  "block w-full min-h-touch rounded-md border border-line-strong bg-surface px-3.5 text-ink " +
  "placeholder:text-ink-faint transition-[border-color,box-shadow] duration-(--duration-fast) " +
  "hover:border-ink-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25 " +
  "disabled:cursor-not-allowed disabled:bg-sunken disabled:text-ink-faint " +
  "aria-invalid:border-danger aria-invalid:focus:ring-danger/25";

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  /** שדה של מספר או סכום: גופן ברוחב קבוע, כיוון משמאל לימין, מקלדת מספרים. */
  numeric?: boolean;
};

export function Input({ numeric = false, className, dir, inputMode, ...rest }: InputProps) {
  return (
    <input
      dir={dir ?? (numeric ? "ltr" : undefined)}
      inputMode={inputMode ?? (numeric ? "decimal" : undefined)}
      className={cx(CONTROL, numeric && "num text-end", className)}
      {...rest}
    />
  );
}

/**
 * שדה טקסט של כמה שורות: הערה, או טבלה שמדביקים מגיליון. אותו מראה כמו Input.
 * הכיוון נקבע לפי התוכן, כך שטקסט באנגלית או מספרים מתיישרים נכון.
 */
export function Textarea({ className, rows = 3, dir = "auto", ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={rows} dir={dir} className={cx(CONTROL, "py-2.5", className)} {...rest} />;
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement>;

/** בורר מובנה של הדפדפן: בטלפון נפתח הגלגל של המכשיר, והוא נגיש בלי קוד נוסף. */
export function Select({ className, children, ...rest }: SelectProps) {
  return (
    <span className="relative block">
      <select className={cx(CONTROL, "appearance-none pe-10", className)} {...rest}>
        {children}
      </select>
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 end-3 my-auto size-5 text-ink-muted"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </span>
  );
}

type ControlProps = {
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

type FieldProps = {
  label: string;
  /** הסבר קצר מתחת לשדה. */
  hint?: string;
  /** הודעת שגיאה. כשיש, השדה מסומן כלא תקין והיא מוקראת לקורא מסך. */
  error?: string | null;
  /** שדה אחד: Input, Select או Textarea. Field מחבר אליו את התווית וההודעות. */
  children: ReactElement<ControlProps>;
  className?: string;
};

export function Field({ label, hint, error, children, className }: FieldProps) {
  const autoId = useId();
  const id = children.props.id ?? autoId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [children.props["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      {cloneElement(children, {
        id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : children.props["aria-invalid"],
      })}
      {hint && !error ? (
        <p id={hintId} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
