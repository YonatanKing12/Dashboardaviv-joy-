import { EmptyState, Notice } from "@/ui";
import { CellcomIcon } from "@/ui/icons";
import type { RecordSaleResult } from "../actions";
import type { Named, SaleFormModel } from "../types";
import { SaleForm, type SaleForEmployeeInput } from "./sale-form";

type Props = {
  ready: boolean;
  today: string;
  models: SaleFormModel[];
  employees: Array<Named & { storeId: number | null }>;
  /** לבעלים: הסניפים לבחירה. למנהל ריק. */
  branches: Named[];
  branchName: string | null;
  loadError: boolean;
  submit: (input: SaleForEmployeeInput) => Promise<RecordSaleResult>;
};

/**
 * מנהל או בעלים רושם מכירת סלקום בשביל עובד: מכירה ישנה, או סוכן שלא רשם בזמן.
 * אותו טופס כמו של הסוכן, עם "על שם מי" (ולבעלים גם סניף) ותאריך בלי מגבלה.
 */
export function EmployeeSaleScreen({ ready, today, models, employees, branches, branchName, loadError, submit }: Props) {
  if (!ready) {
    return (
      <EmptyState icon={<CellcomIcon />} title="אי אפשר לרשום מכירה מהמשתמש הזה">
        <p>המשתמש שלך לא משויך לסניף, ולכן המערכת לא יודעת על איזה סניף לרשום את המכירה.</p>
        <p>בעל העסק משייך את זה במסך ההגדרות.</p>
      </EmptyState>
    );
  }
  if (loadError) {
    return (
      <EmptyState icon={<CellcomIcon />} title="הטופס לא נטען">
        <p>לא הצלחנו לטעון את רשימת הדגמים או העובדים. כדאי לרענן את המסך.</p>
      </EmptyState>
    );
  }
  if (employees.length === 0) {
    return (
      <EmptyState icon={<CellcomIcon />} title="אין עובדים לרשום על שמם">
        <p>{branchName ? `לא נמצאו עובדים פעילים שמשויכים ל${branchName}.` : "לא נמצאו עובדים פעילים."}</p>
        <p>עובדים משויכים לסניף במסך ההגדרות.</p>
      </EmptyState>
    );
  }

  return (
    <div className="flex w-full max-w-prose flex-col gap-5">
      <div>
        <h2 className="text-lg font-bold text-ink">מכירה בשביל עובד</h2>
        <p className="mt-1 text-sm text-ink-muted">
          למכירה ישנה, או לסוכן שלא רשם בזמן. {branchName ? `המכירה תירשם על ${branchName}. ` : ""}
          המכירה נספרת לעובד שנבחר, ונרשם ביומן מי הקליד אותה.
        </p>
      </div>
      {models.length === 0 ? (
        <Notice>עוד לא הוגדרו דגמים לטופס. בינתיים אפשר לבחור &quot;אחר&quot; ולכתוב איזה מכשיר נמכר.</Notice>
      ) : null}
      <SaleForm models={models} today={today} onBehalf={{ employees, branches }} submit={submit} />
    </div>
  );
}
