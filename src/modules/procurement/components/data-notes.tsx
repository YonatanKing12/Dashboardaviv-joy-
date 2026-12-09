import { Notice } from "@/ui";
import type { DataNotes } from "../types";

/** מה שהמשתמש צריך לדעת על הנתונים שמאחורי המסך: הגדרה חסרה, או טעינה חלקית. */
export function DataNotesBlock({ notes }: { notes: DataNotes }) {
  if (!notes.truncated && notes.missingSettings.length === 0) return null;
  return (
    <Notice className="flex flex-col gap-2 print:hidden">
      {notes.truncated ? <p>לא כל הפריטים נטענו, ולכן הרשימה כאן חלקית. פנו למנהל המערכת.</p> : null}
      {notes.missingSettings.length > 0 ? (
        <p>
          {notes.missingSettings.length === 1 ? "הגדרה אחת חסרה במסד" : `${notes.missingSettings.length} הגדרות חסרות במסד`}: {notes.missingSettings.join(", ")}. החישוב
          משתמש בערך הרגיל שלהן. אפשר לקבוע אותן במסך ההגדרות.
        </p>
      ) : null}
    </Notice>
  );
}
