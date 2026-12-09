import { Page, PageSkeleton } from "@/ui";

/**
 * השלד הכללי: מוצג בכל מסך שאין לו loading.tsx משלו. כותרת, מספר מרכזי ורשימה,
 * בלי להתחייב למבנה של מסך מסוים. למצפן יש שלד משלו ב-‎(compass)/loading.tsx.
 */
export default function Loading() {
  return (
    <Page>
      <PageSkeleton />
    </Page>
  );
}
