# שכר (`/payroll`)

יעדים, בונוסים, חישוב שכר. גם מסכי הפורטל של הסוכן (‎/portal) נבנים מכאן.

- `domain/`: לוגיקה עסקית טהורה, בלי מסד ובלי React, עם בדיקות. קובץ מרכזי: payroll.ts (שכר ובונוס, כולל תקרות).
- `queries.ts`: קריאות מהמסד, שרת בלבד. כל פונקציה מתחילה ב-`requireModule("payroll")`.
- `actions.ts`: פעולות שרת: שומר הרשאה, אימות קלט ב-zod, כתיבה. בדיקת lint נכשלת בלי שומר.
- `components/`: רכיבי המודול. לא ניגשים למסד; מקבלים נתונים מוכנים מהעמוד.

העמוד עצמו ב-`src/app/(app)/payroll/page.tsx`. לא מייבאים ממודול אחר; משותף עובר ל-`src/lib` או ל-`src/ui`.

## מה יש כאן

- `domain/payroll.ts`: `computePayroll`, המקום היחיד שמחשב שכר. הכללים והמקורות שלהם בראש הקובץ.
- `domain/frozen.ts`: שמירה וקריאה של תוצאות תקופה שנסגרה, בלי חישוב מחדש.
- `domain/export.ts`: הקובץ לרואה החשבון (CSV), מאותן תוצאות.
- `domain/portal.ts`: מה שהאזור האישי מבליט, מתוך אותו פירוט.
- `domain/rules.ts`: אימות מדרגות, ושדות של תקופה חדשה (ימים מהלוח).
- `domain/metrics-upload.ts`: פענוח של טבלת מדדים שהודבקה מגיליון.
- `fixtures.ts`: נתוני דוגמה מומצאים לתצוגה המקדימה ב-`/dev/preview/payroll`.

המסכים: `/payroll` (בעלים: שכר; מנהל: הסניף שלו), `/payroll/employee/[id]`, `/payroll/targets`,
`/payroll/rules`, `/payroll/upload`, `/payroll/export`, ו-`/portal`.
