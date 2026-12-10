import { Notice, UnclassifiedStoresNotice } from "@/ui";
import type { DataNotes } from "../types";

/** מחסנים שעוד לא סווגו: כמה, והאם המשתמש רשאי לסווג בעצמו (הבעלים). */
export type StoresGap = { unclassified: number | null; canClassify: boolean };

/**
 * מה שהמשתמש צריך לדעת על הנתונים שמאחורי המסך: מחסנים שהמלאי שלהם עוד לא נספר,
 * הגדרה חסרה, או טעינה חלקית.
 */
export function DataNotesBlock({ notes, stores, storesEffect }: { notes: DataNotes; stores?: StoresGap; storesEffect?: string }) {
  const storesNotice =
    stores && storesEffect ? <UnclassifiedStoresNotice count={stores.unclassified} canClassify={stores.canClassify} effect={storesEffect} /> : null;
  if (!notes.truncated && notes.missingSettings.length === 0) return storesNotice;
  return (
    <>
      {storesNotice}
      <Notice className="flex flex-col gap-2 print:hidden">
        {notes.truncated ? <p>לא כל הפריטים נטענו, ולכן הרשימה כאן חלקית. פנו למנהל המערכת.</p> : null}
        {notes.missingSettings.length > 0 ? (
          <p>
            {notes.missingSettings.length === 1 ? "הגדרה אחת חסרה במסד" : `${notes.missingSettings.length} הגדרות חסרות במסד`}: {notes.missingSettings.join(", ")}. החישוב
            משתמש בערך הרגיל שלהן. אפשר לקבוע אותן במסך ההגדרות.
          </p>
        ) : null}
      </Notice>
    </>
  );
}
