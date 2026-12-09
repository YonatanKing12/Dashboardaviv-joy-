import type { Metadata } from "next";
import type { ReactNode } from "react";
import { formatDate, formatNumber, formatPercent, formatShekel } from "@/lib/format";
import {
  BackLink,
  Badge,
  Button,
  DataList,
  DownloadLink,
  EmptyState,
  Field,
  Input,
  LinkTabs,
  Money,
  Notice,
  Num,
  Page,
  PageSkeleton,
  Pager,
  Select,
  Skeleton,
  SkeletonText,
  Stat,
  StatGroup,
  Textarea,
  ThemeToggle,
  type DataListColumn,
} from "@/ui";
import { CheckIcon, ReceiptsIcon } from "@/ui/icons";
import { Brand } from "../../_shell/brand";
import { ActionDemo, DialogDemo, TabsDemo, ToastDemo } from "./demos";

export const metadata: Metadata = { title: "רכיבי הבסיס" };

/** נתוני הדגמה לקטלוג בלבד. לא מוצרים, לא עובדים ולא סכומים אמיתיים. */
type SampleRow = { id: string; name: string; qty: number; cost: number; share: number; state: "ok" | "soon" | "late" };
const SAMPLE_ROWS: SampleRow[] = [
  { id: "1", name: "פריט לדוגמה א", qty: 12, cost: 1890, share: 0.42, state: "ok" },
  { id: "2", name: "פריט לדוגמה ב, עם שם ארוך במיוחד שנשבר לשתי שורות", qty: 3, cost: 4250.5, share: 0.08, state: "soon" },
  { id: "3", name: "פריט לדוגמה ג", qty: 140, cost: 129, share: -0.031, state: "late" },
];
const STATE_BADGE = {
  ok: <Badge tone="positive">תקין</Badge>,
  soon: <Badge tone="warning">נסגר בעוד 3 ימים</Badge>,
  late: <Badge tone="danger">החלון נסגר</Badge>,
} as const;
const COLUMNS: Array<DataListColumn<SampleRow>> = [
  { key: "name", header: "פריט", primary: true, cell: (r) => r.name },
  { key: "qty", header: "כמות", numeric: true, cell: (r) => formatNumber(r.qty) },
  { key: "cost", header: "עלות יחידה", numeric: true, cell: (r) => formatShekel(r.cost, { agorot: true }) },
  { key: "share", header: "שינוי", numeric: true, cell: (r) => formatPercent(r.share, { signed: true }) },
  { key: "state", header: "מצב", cell: (r) => STATE_BADGE[r.state] },
];
/** אותה רשימה במצב קומפקטי: הסכום ליד שם הפריט, והשאר בשורת משנה. */
const COMPACT_COLUMNS: Array<DataListColumn<SampleRow>> = [
  { key: "name", header: "פריט", primary: true, cell: (r) => r.name },
  { key: "qty", header: "כמות", numeric: true, cell: (r) => formatNumber(r.qty) },
  { key: "cost", header: "עלות יחידה", numeric: true, cell: (r) => (r.id === "3" ? "אין מחיר" : formatShekel(r.cost, { agorot: true })) },
  { key: "share", header: "שינוי", numeric: true, skipWhen: (r) => r.share < 0, cell: (r) => formatPercent(r.share, { signed: true }) },
  { key: "total", header: "סך הכול", numeric: true, lead: true, cell: (r) => formatShekel(r.qty * r.cost) },
  { key: "state", header: "מצב", noLabel: true, cell: (r) => STATE_BADGE[r.state] },
];
const CATALOG = "/dev/ui";

function Block({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-5 border-t border-line pt-8">
      <div>
        <h2 className="text-lg font-bold text-ink">{title}</h2>
        {note ? <p className="mt-1 max-w-prose text-sm text-ink-muted">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

const SWATCHES = [
  ["bg", "bg-bg"],
  ["surface", "bg-surface"],
  ["sunken", "bg-sunken"],
  ["line", "bg-line"],
  ["line-strong", "bg-line-strong"],
  ["ink-faint", "bg-ink-faint"],
  ["ink-muted", "bg-ink-muted"],
  ["ink", "bg-ink"],
  ["accent", "bg-accent"],
  ["accent-soft", "bg-accent-soft"],
  ["warning-soft", "bg-warning-soft"],
  ["warning", "bg-warning"],
  ["danger-soft", "bg-danger-soft"],
  ["danger", "bg-danger"],
] as const;

export default function DevUiPage() {
  return (
    <Page className="gap-10">
      <header className="flex items-center justify-between gap-4">
        <Brand />
        <ThemeToggle />
      </header>

      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">רכיבי הבסיס</h1>
        <p className="mt-2 max-w-prose text-ink-muted">
          כל הרכיבים של <code dir="ltr">src/ui</code> במצביהם. העמוד קיים רק בהרצת פיתוח. הנתונים כאן הם דוגמאות.
        </p>
      </div>

      <Block title="צבעים" note="הכול מ-tokens.css. ירוק אחד, לפעולה ראשית ולמצב חיובי.">
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-3">
          {SWATCHES.map(([name, cls]) => (
            <li key={name} className="flex flex-col gap-1.5">
              <span className={`h-12 rounded-md border border-line ${cls}`} />
              <code className="text-start text-xs text-ink-muted" dir="ltr">
                {name}
              </code>
            </li>
          ))}
        </ul>
      </Block>

      <Block title="טקסט ומספרים" note="Heebo לטקסט, JetBrains Mono למספרים. כל סכום עובר דרך lib/format.ts.">
        <div className="flex flex-col gap-3">
          <p className="text-2xl font-bold tracking-tight">כותרת מסך</p>
          <p className="text-lg font-bold">כותרת מקטע</p>
          <p className="max-w-prose">טקסט רגיל. המערכת מדברת בעברית פשוטה ומסבירה מה קרה ומה עושים עכשיו.</p>
          <p className="text-sm text-ink-muted">טקסט משני, להסברים ולתוויות.</p>
          <p className="text-xs text-ink-faint">הטקסט הקטן ביותר: 13 פיקסלים.</p>
          <dl className="mt-2 grid max-w-sm grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
            <dt className="text-ink-muted">שקלים</dt>
            <dd className="num text-end">{formatShekel(1234567)}</dd>
            <dt className="text-ink-muted">עם אגורות</dt>
            <dd className="num text-end">{formatShekel(980.5, { agorot: true })}</dd>
            <dt className="text-ink-muted">שלילי</dt>
            <dd className="num text-end">{formatShekel(-4200)}</dd>
            <dt className="text-ink-muted">אחוז</dt>
            <dd className="num text-end">{formatPercent(0.324)}</dd>
            <dt className="text-ink-muted">תאריך</dt>
            <dd className="num text-end">{formatDate("2026-01-05T10:00:00Z")}</dd>
            <dt className="text-ink-muted">ערך חסר</dt>
            <dd className="num text-end">{formatShekel(null)}</dd>
          </dl>
        </div>
      </Block>

      <Block title="Button" note="ראשי אחד למסך. גובה מגע של 44 פיקסלים.">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary">שמירת ההחלטה</Button>
          <Button>ביטול</Button>
          <Button variant="ghost">דילוג</Button>
          <Button variant="danger">מחיקת השיק</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" icon={<CheckIcon className="size-[1.125rem]" />}>
            עם אייקון
          </Button>
          <Button variant="primary" loading>
            שומר
          </Button>
          <Button variant="primary" disabled>
            לא זמין
          </Button>
          <Button size="sm">קטן</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="danger-quiet">השבתת המשתמש</Button>
          <DownloadLink href={CATALOG}>ייצוא לאקסל</DownloadLink>
        </div>
        <p className="max-w-prose text-sm text-ink-muted">
          פעולה הרסנית שפותחת חלון אישור מקבלת danger-quiet; האישור עצמו הוא danger. DownloadLink הוא קישור להורדת קובץ.
        </p>
        <div className="max-w-sm">
          <Button variant="primary" block>
            רוחב מלא, לטלפון
          </Button>
        </div>
      </Block>

      <Block title="Field, Input, Select" note="תווית תמיד נראית. שגיאה מסבירה מה לתקן.">
        <div className="grid max-w-prose gap-5">
          <Field label="שם הספק" hint="כפי שהוא מופיע בקומקס">
            <Input placeholder="לדוגמה: ספק לדוגמה בע״מ" />
          </Field>
          <Field label="סכום השיק">
            <Input numeric defaultValue="12,500.00" />
          </Field>
          <Field label="תאריך פירעון" error="התאריך כבר עבר. בחרו תאריך מהיום והלאה.">
            <Input type="date" defaultValue="2026-01-05" />
          </Field>
          <Field label="סניף">
            <Select defaultValue="a">
              <option value="a">סניף לדוגמה א</option>
              <option value="b">סניף לדוגמה ב</option>
            </Select>
          </Field>
          <Field label="שדה נעול" hint="נקבע בהגדרות">
            <Input disabled defaultValue="14 יום" />
          </Field>
          <Field label="הערה (לא חובה)" hint="Textarea: טקסט של כמה שורות, באותו מראה של Input.">
            <Textarea rows={2} defaultValue="לתאם את ההחזרה עם הספק עד יום חמישי." />
          </Field>
        </div>
      </Block>

      <Block title="useAction" note="ה-hook מ-lib/use-action מריץ פעולת שרת מטופס: מצב המתנה בכפתור, Toast בהצלחה, והודעת שגיאה ליד הטופס.">
        <ActionDemo />
      </Block>

      <Block title="Badge" note="ניטרלי כברירת מחדל. צבע רק כשיש מה לומר.">
        <div className="flex flex-wrap gap-2">
          <Badge>טיוטה</Badge>
          <Badge tone="positive">בוצע</Badge>
          <Badge tone="warning">נסגר בעוד 3 ימים</Badge>
          <Badge tone="danger">באיחור</Badge>
        </div>
      </Block>

      <Block title="Notice" note="הודעה בתוך המסך. בלי כותרת: הערה שקטה או שגיאת טופס. עם כותרת: משהו שדורש טיפול, עם קישור לשם.">
        <div className="flex max-w-prose flex-col gap-3">
          <Notice>
            3 שיקים על סך <Money value={12400} /> לא מקושרים לספק, ולכן לא נכללים ביתרות.
          </Notice>
          <Notice tone="danger" role="alert">
            השמירה נכשלה. בדוק את החיבור ונסה שוב.
          </Notice>
          <Notice tone="neutral">הנתונים כאן הם של אתמול. הטעינה הבאה הלילה.</Notice>
          <Notice title="2 מחסנים בלי סיווג" action={{ href: CATALOG, label: "לסיווג" }}>
            מחסן בלי סיווג לא נכלל בחישוב ההעברות.
          </Notice>
        </div>
      </Block>

      <Block title="Num, Money" note="מספר או סכום בתוך משפט: גופן המספרים, והסימן נשאר צמוד לסכום גם בטקסט מימין לשמאל.">
        <p className="max-w-prose">
          נמכרו <Num>{formatNumber(128)}</Num> יחידות בסכום של <Money value={45210.5} agorot />, שהם{" "}
          <Num className="font-medium text-accent">{formatPercent(0.124, { signed: true })}</Num> מול החודש הקודם.
        </p>
      </Block>

      <Block title="Stat" note="תשובה אחת בראש המסך, ועד שלושה מספרים תומכים. בלי כרטיסים.">
        <StatGroup>
          <Stat size="lead" label="מכירות החודש" value={formatShekel(1284300)} hint="עד אתמול, כולל" />
        </StatGroup>
        <StatGroup className="grid-cols-2 md:grid-cols-3">
          <Stat label="רווח גולמי" value={formatPercent(0.318)} tone="positive" />
          <Stat label="צפי לסוף החודש" value={formatShekel(2105000)} />
          <Stat label="קליטות בסיכון" value={formatNumber(7)} tone="warning" hint="חלון ההחזרה נסגר השבוע" />
        </StatGroup>
      </Block>

      <Block title="DataList" note="אותם נתונים: רשימה בטלפון, טבלה במחשב. בלי גלילה אופקית.">
        <DataList caption="פריטים לדוגמה" columns={COLUMNS} rows={SAMPLE_ROWS} rowKey={(r) => r.id} />
      </Block>

      <Block
        title="DataList, מצב קומפקטי"
        note="לרשימות של ארבע עמודות ומעלה. בטלפון: שם הפריט והערך הראשי בשורה אחת, והשאר בשורת משנה. במחשב: אותה טבלה. טקסט בעמודה מספרית (אין מחיר) נשאר בגופן הרגיל."
      >
        <DataList compact caption="פריטים לדוגמה, קומפקטי" columns={COMPACT_COLUMNS} rows={SAMPLE_ROWS} rowKey={(r) => r.id} />
        <Pager page={2} pageCount={7} hrefFor={() => CATALOG} summary={<><Num>{formatNumber(402)}</Num> פריטים</>} />
      </Block>

      <Block title="Pager" note="כל רשימה ארוכה מדופדפת. כשמספר העמודים לא ידוע מעבירים hasNext.">
        <div className="flex max-w-prose flex-col gap-4">
          <Pager page={1} pageCount={4} hrefFor={() => CATALOG} />
          <Pager page={3} hasNext hrefFor={() => CATALOG} />
        </div>
      </Block>

      <Block title="LinkTabs, BackLink" note="ניווט משנה בין מסכים של מודול: קישורים, לכל מסך כתובת משלו. BackLink חוזר מעמוד משנה.">
        <LinkTabs
          label="מסכים לדוגמה"
          items={[
            { href: CATALOG, label: "להחלטה", active: true },
            { href: `${CATALOG}?tab=all`, label: "כל הקליטות" },
            { href: `${CATALOG}?tab=saved`, label: "הזמנות שמורות" },
            { href: `${CATALOG}?tab=settings`, label: "הגדרות" },
          ]}
        />
        <BackLink href={CATALOG}>לכל ההזמנות</BackLink>
      </Block>

      <Block title="Tabs" note="מחליף תוכן באותו עמוד. חצים במקלדת עוברים בין הלשוניות.">
        <TabsDemo />
      </Block>

      <Block title="Dialog / Sheet">
        <div>
          <DialogDemo />
        </div>
      </Block>

      <Block title="Toast" note="מאשר שפעולה קרתה, באותן מילים של הכפתור.">
        <ToastDemo />
      </Block>

      <Block title="EmptyState" note="תמיד מסביר למה ריק ומה עושים.">
        <EmptyState
          icon={<ReceiptsIcon />}
          title="אין קליטות שדורשות החלטה"
          action={<Button>לכל הקליטות</Button>}
          className="py-0"
        >
          <p>כל מה שנכנס בשבועיים האחרונים נמכר או טופל. קליטה חדשה תופיע כאן שלושה ימים לפני סוף חלון ההחזרה.</p>
        </EmptyState>
      </Block>

      <Block title="Skeleton" note="תופס את מקום התוכן בזמן טעינה.">
        <div className="flex max-w-prose flex-col gap-4">
          <Skeleton className="h-11 w-52" />
          <SkeletonText lines={3} />
        </div>
        <p className="text-sm text-ink-muted">PageSkeleton, השלד הכללי של מסך בטעינה:</p>
        <div className="max-w-prose">
          <PageSkeleton />
        </div>
      </Block>
    </Page>
  );
}
