import { formatNumber } from "@/lib/format";
import { ButtonLink } from "@/ui";

/** דפדוף פשוט: הקודם, הבא, ואיפה אנחנו. לא מוצג כשיש עמוד אחד. */
export function Pager({ page, pages, hrefFor }: { page: number; pages: number; hrefFor: (page: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="דפדוף" className="flex items-center justify-between gap-4 pt-2 print:hidden">
      <ButtonLink href={hrefFor(page - 1)} size="sm" aria-disabled={page <= 1} tabIndex={page <= 1 ? -1 : undefined}>
        הקודם
      </ButtonLink>
      <span className="text-sm text-ink-muted">
        עמוד <span className="num">{formatNumber(page)}</span> מתוך <span className="num">{formatNumber(pages)}</span>
      </span>
      <ButtonLink href={hrefFor(page + 1)} size="sm" aria-disabled={page >= pages} tabIndex={page >= pages ? -1 : undefined}>
        הבא
      </ButtonLink>
    </nav>
  );
}
