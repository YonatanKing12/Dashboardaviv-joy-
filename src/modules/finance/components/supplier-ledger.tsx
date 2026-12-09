import Link from "next/link";
import { formatDate, formatNumber, formatShekel } from "@/lib/format";
import { Badge, ButtonLink, Money, Page, Pager, Section, Stat, StatGroup } from "@/ui";
import type { LedgerEntryView, SupplierLedgerData } from "../types";
import { AddLedgerEntry, DeleteLedgerEntry } from "./ledger-entry-form";
import { ViewLinks } from "./parts";

function EntryAmount({ entry }: { entry: LedgerEntryView }) {
  if (entry.notCounted) {
    return <Money value={entry.debit > 0 ? entry.debit : entry.credit} agorot className="text-ink-muted" />;
  }
  // תנועה שנספרת: סכום חיובי מוסיף לחוב, סכום במינוס מוריד ממנו.
  return <Money value={entry.effect} agorot className="text-ink" />;
}

function Entry({ entry, supplierId }: { entry: LedgerEntryView; supplierId: number }) {
  return (
    <li className="flex items-start justify-between gap-4 border-b border-line py-3 last:border-b-0">
      <div className="min-w-0">
        <div className="break-words font-medium text-ink">{entry.title}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
          <span className="num">{formatDate(entry.date)}</span>
          {entry.ref ? (
            <span>
              מספר <bdi className="num">{entry.ref}</bdi>
            </span>
          ) : null}
          {entry.notCounted ? <Badge>לא נספר ביתרה</Badge> : null}
        </div>
        {entry.note ? <div className="mt-1 break-words text-sm text-ink-muted">{entry.note}</div> : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <EntryAmount entry={entry} />
        {entry.manualId ? <DeleteLedgerEntry id={entry.manualId} supplierId={supplierId} title={entry.title} /> : null}
      </div>
    </li>
  );
}

/** כרטסת ספק: היתרה, ממה היא מורכבת, והתנועות. */
export function SupplierLedgerScreen({ data, base, today }: { data: SupplierLedgerData; base: string; today: string }) {
  const { supplier, balance, lines } = data;
  const self = `${base}/suppliers/${supplier.id}`;
  const owesUs = balance.balance < 0;
  const { checksPaid, invoicesNet, purchasesNet } = balance.notCounted;

  return (
    <Page>
      <div className="flex flex-col gap-1">
        <Link href={base} className="inline-flex min-h-touch items-center self-start text-sm font-medium text-ink-muted underline underline-offset-4 hover:text-ink">
          כל הספקים
        </Link>
        <h2 className="break-words text-2xl font-bold text-ink">{supplier.name}</h2>
      </div>

      <StatGroup>
        <Stat
          size="lead"
          label={owesUs ? "הספק חייב לנו" : "החוב לספק"}
          tone={owesUs ? "positive" : "default"}
          value={formatShekel(Math.abs(balance.balance), { agorot: true })}
        />
      </StatGroup>

      <Section title="ממה זה מורכב">
        {lines.length > 0 ? (
          <dl className="max-w-prose">
            {lines.map((line) => (
              <div key={line.key} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
                <dt className="text-ink">{line.label}</dt>
                <dd>
                  <Money value={line.amount} agorot />
                </dd>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-4 py-2.5 font-bold">
              <dt>{owesUs ? "הספק חייב לנו" : "החוב לספק"}</dt>
              <dd>
                <Money value={Math.abs(balance.balance)} agorot />
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-ink-muted">אין שיקים פתוחים לספק הזה ואין תנועות ידניות, ולכן היתרה אפס.</p>
        )}
        <p className="max-w-prose text-sm text-ink-muted">
          שיקים שכבר נפרעו{checksPaid > 0 ? <> (<Money value={checksPaid} />)</> : null}, חשבוניות
          {invoicesNet !== 0 ? <> (<Money value={invoicesNet} />)</> : null} ורכש מקומקס
          {purchasesNet !== 0 ? <> (<Money value={purchasesNet} />)</> : null} מופיעים בכרטסת אבל לא נספרים בחוב: כל קנייה מכוסה בשיק, ושיק שתאריכו עבר נחשב
          ששולם.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <AddLedgerEntry supplierId={supplier.id} supplierName={supplier.name} today={today} />
          <ButtonLink href={`${self}/reconcile`}>התאמה מול הכרטסת של הספק</ButtonLink>
        </div>
      </Section>

      <Section title="תנועות">
        <ViewLinks
          label="אילו תנועות להציג"
          items={[
            { href: self, label: "מה שמרכיב את החוב", active: data.view === "balance" },
            { href: `${self}?view=all`, label: "כל התנועות", active: data.view === "all" },
          ]}
        />
        {data.entries.length > 0 ? (
          <ul>
            {data.entries.map((entry) => (
              <Entry key={entry.key} entry={entry} supplierId={supplier.id} />
            ))}
          </ul>
        ) : (
          <p className="text-ink-muted">
            {data.view === "balance"
              ? "אין שיקים פתוחים ואין תנועות ידניות. שיקים שנפרעו וחשבוניות נמצאים תחת \"כל התנועות\"."
              : "אין תנועות לספק הזה. שיקים מגיעים מייבוא קומקס או מהקלדה במסך השיקים."}
          </p>
        )}
        {data.view === "all" ? (
          <>
            <p className="text-sm text-ink-muted">
              <span className="num">{formatNumber(data.total)}</span> תנועות בסך הכול.
            </p>
            <Pager page={data.page} pageCount={data.pageCount} hrefFor={(p) => `${self}?view=all&page=${p}`} />
          </>
        ) : null}
      </Section>
    </Page>
  );
}
