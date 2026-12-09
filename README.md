# Compass

מערכת הניהול הפנימית של הרשת: מצפן, מחסנים, רכש, כספים, שכר, סלקום, קליטות והגדרות, ופורטל אישי לסוכנים.
Next.js 16, React 19, TypeScript, Tailwind v4, Supabase.

כספים הוא שיקים, ייבוא שיקים ותזרים שיקים בלבד: מסכי הנהלת החשבונות (יתרות ספקים, כרטסת, התאמת כרטסת) הוסרו בהחלטת הבעלים ב-9.12.2026, והטבלאות במסד נשארו.

**הארכיטקטורה והכללים המחייבים:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). קוראים אותו לפני שכותבים קוד.

## הרצה

דרוש Node 22 ומעלה.

```bash
npm install
cp .env.example .env.local   # וממלאים את ארבעת הערכים
npm run dev                  # http://localhost:3000
```

משתנה סביבה חסר מפיל את השרת בעלייה, עם הודעה שאומרת מה חסר. אין מעקף.

## בדיקות

```bash
npm run typecheck
npm run lint      # ESLint, ובדיקה שכל פעולת שרת מתחילה בשומר הרשאה
npm run test      # Vitest, עם ערכי הדמה מ-.env.test
npm run build     # דורש משתני סביבה; בלי מסד: set -a; . ./.env.test; set +a; npm run build
```

## איפה מה

| מקום | מה יש שם |
|---|---|
| `src/app` | נתיבים בלבד: שומר הרשאה והרכבה של רכיבי מודול |
| `src/modules/<module>` | הקוד של כל מסך: `domain`, `queries.ts`, `actions.ts`, `components` |
| `src/ui` | רכיבי הבסיס. קטלוג חי ב-`/dev/ui` (בהרצת פיתוח בלבד) |
| `src/app/tokens.css` | כל הצבעים, הגופנים, הריווח והרדיוסים |
| `src/lib/auth` | משתמש נוכחי, מפת ההרשאות (`permissions.ts`), שומרים |
| `src/lib/supabase` | שלושה לקוחות: דפדפן, שרת (בזהות המשתמש), שירות (משימות מתוזמנות בלבד) |
| `src/proxy.ts` | בלי session תקף כל נתיב מפנה ל-`/login`; `/api/cron` נבדק מול `CRON_SECRET` |
| `supabase/migrations` | כל סכמת המסד |

## מסך חדש במודול

1. הלוגיקה העסקית ב-`src/modules/<module>/domain`, עם בדיקות.
2. קריאה ב-`queries.ts` ופעולה ב-`actions.ts`. שתיהן מתחילות ב-`await requireModule("<module>")`.
3. רכיבים ב-`components`, מרכיבי `@/ui` בלבד.
4. העמוד ב-`src/app` קורא ל-`requireModule`, מביא נתונים ומרכיב.

הרשאה של תפקיד למודול משנים בשורה אחת ב-`src/lib/auth/permissions.ts`; הניווט מתעדכן לבד.
