import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { cx } from "@/lib/cx";
import { SpinnerIcon } from "./icons";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-quiet";
export type ButtonSize = "md" | "sm";

const VARIANTS: Record<ButtonVariant, string> = {
  // ירוק מלא: פעולה ראשית אחת במסך.
  primary: "bg-accent text-on-accent hover:bg-accent-hover",
  secondary: "border border-line-strong bg-transparent text-ink hover:bg-sunken",
  ghost: "bg-transparent text-ink-muted hover:bg-sunken hover:text-ink",
  danger: "bg-danger-solid text-on-danger hover:opacity-90",
  // פעולה הרסנית שעוד דורשת אישור: הכפתור שפותח את חלון האישור. האישור עצמו הוא danger.
  "danger-quiet": "border border-danger/45 bg-transparent text-danger hover:bg-danger-soft",
};

const SIZES: Record<ButtonSize, string> = {
  md: "min-h-touch px-5 text-base",
  // קטן במחשב בלבד; בטלפון אזור המגע נשאר 44 פיקסלים.
  sm: "min-h-touch px-4 text-sm md:min-h-9 md:px-3.5",
};

export function buttonClasses(options: { variant?: ButtonVariant; size?: ButtonSize; block?: boolean } = {}) {
  return cx(
    "inline-flex select-none items-center justify-center gap-2 rounded-md font-medium",
    "transition-[background-color,opacity,scale] duration-(--duration-fast) active:scale-[0.98]",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    VARIANTS[options.variant ?? "secondary"],
    SIZES[options.size ?? "md"],
    options.block && "w-full",
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** רוחב מלא. מתאים לפעולה ראשית בטלפון. */
  block?: boolean;
  /** מציג סימן המתנה וחוסם לחיצה נוספת. הטקסט נשאר, כדי שהרוחב לא יקפוץ. */
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({
  variant,
  size,
  block,
  loading = false,
  icon,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(buttonClasses({ variant, size, block }), className)}
      {...rest}
    >
      {loading ? <SpinnerIcon className="size-[1.125rem] animate-spin" /> : icon}
      {children}
    </button>
  );
}

type ButtonLinkProps = ComponentProps<typeof Link> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
};

/** קישור שנראה כמו כפתור. לניווט; לפעולה משתמשים ב-Button. */
export function ButtonLink({ variant, size, block, className, ...rest }: ButtonLinkProps) {
  return <Link className={cx(buttonClasses({ variant, size, block }), className)} {...rest} />;
}

type DownloadLinkProps = Omit<ComponentProps<"a">, "download"> & {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
};

/**
 * קישור להורדת קובץ (ייצוא לאקסל, קובץ לרואה החשבון) שנראה כמו כפתור.
 * קישור רגיל ולא Link: היעד הוא נתיב שמחזיר קובץ, לא מסך.
 */
export function DownloadLink({ variant, size, block, className, children, ...rest }: DownloadLinkProps) {
  return (
    <a download className={cx(buttonClasses({ variant, size, block }), className)} {...rest}>
      {children}
    </a>
  );
}
