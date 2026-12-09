import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { formatNumber } from "@/lib/format";
import { ButtonLink } from "./button";

type PagerProps = {
  page: number;
  /** מספר העמודים, כשהוא ידוע. */
  pageCount?: number;
  /** כשמספר העמודים לא ידוע (הרשימה נקראת עמוד אחד קדימה): האם יש עמוד נוסף. */
  hasNext?: boolean;
  /** בונה כתובת לעמוד נתון, עם הסינון הנוכחי. */
  hrefFor: (page: number) => string;
  /** טקסט קצר אחרי מספר העמוד: "128 עסקאות". מוצג גם כשיש עמוד אחד. */
  summary?: ReactNode;
  /** false משאיר את מיקום הגלילה במעבר עמוד, כשהרשימה אינה ראש המסך. */
  scroll?: boolean;
  className?: string;
};

/**
 * דפדוף של רשימה ארוכה: הקודם, איפה אנחנו, הבא. כל רשימה ארוכה מדופדפת במסד
 * (ARCHITECTURE סעיף 10), והמצב נשמר בכתובת. לא מוצג כשאין לאן לעבור.
 */
export function Pager({ page, pageCount, hasNext, hrefFor, summary, scroll, className }: PagerProps) {
  const next = hasNext ?? (pageCount !== undefined && page < pageCount);
  const previous = page > 1;

  if (!next && !previous) {
    return summary ? <p className={cx("text-sm text-ink-muted", className)}>{summary}</p> : null;
  }

  return (
    <nav aria-label="דפדוף" className={cx("flex items-center justify-between gap-3 pt-2 print:hidden", className)}>
      {previous ? (
        <ButtonLink href={hrefFor(page - 1)} size="sm" scroll={scroll}>
          הקודם
        </ButtonLink>
      ) : (
        <span />
      )}
      <p className="min-w-0 text-center text-sm text-ink-muted">
        עמוד <span className="num">{formatNumber(page)}</span>
        {pageCount !== undefined ? (
          <>
            {" "}
            מתוך <span className="num">{formatNumber(pageCount)}</span>
          </>
        ) : null}
        {summary ? <>, {summary}</> : null}
      </p>
      {next ? (
        <ButtonLink href={hrefFor(page + 1)} size="sm" scroll={scroll}>
          הבא
        </ButtonLink>
      ) : (
        <span />
      )}
    </nav>
  );
}
