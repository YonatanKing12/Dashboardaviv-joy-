import { EmptyState, Section } from "@/ui";
import { CellcomIcon } from "@/ui/icons";
import type { RecordSaleResult } from "../actions";
import type { SaleInput } from "../domain/sale";
import type { CellcomSaleRow, SaleFormModel } from "../types";
import { MySalesToday } from "./my-sales-today";
import { SaleForm } from "./sale-form";

type Props = {
  ready: boolean;
  today: string;
  models: SaleFormModel[];
  todaySales: CellcomSaleRow[];
  loadError: boolean;
  submit: (input: SaleInput) => Promise<RecordSaleResult>;
};

/** מסך הסוכן: טופס מכירה, ומתחתיו המכירות שלו מהיום. */
export function AgentSaleScreen({ ready, today, models, todaySales, loadError, submit }: Props) {
  if (!ready) {
    return (
      <EmptyState icon={<CellcomIcon />} title="אי אפשר לרשום מכירה מהמשתמש הזה">
        <p>המשתמש שלך עוד לא משויך לעובד ולסניף, ולכן המערכת לא יודעת על מי לרשום את המכירה.</p>
        <p>מנהל המערכת משייך את זה במסך ההגדרות. אחרי השיוך הטופס יופיע כאן.</p>
      </EmptyState>
    );
  }
  if (loadError) {
    return (
      <EmptyState icon={<CellcomIcon />} title="הטופס לא נטען">
        <p>לא הצלחנו לטעון את רשימת הדגמים. כדאי לרענן את המסך; אם זה חוזר, לפנות למנהל הסניף.</p>
      </EmptyState>
    );
  }

  return (
    <div className="flex w-full max-w-prose flex-col gap-10">
      <Section title="מכירת סלקום חדשה">
        {models.length === 0 ? (
          <p className="rounded-md bg-warning-soft px-4 py-3 text-sm text-warning">
            עוד לא הוגדרו דגמים לטופס. בינתיים אפשר לבחור &quot;אחר&quot; ולכתוב איזה מכשיר נמכר.
          </p>
        ) : null}
        <SaleForm models={models} today={today} submit={submit} />
      </Section>
      <MySalesToday sales={todaySales} />
    </div>
  );
}
