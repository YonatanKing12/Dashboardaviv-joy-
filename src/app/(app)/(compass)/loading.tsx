import { CompassSkeleton } from "@/modules/dashboard/components/compass-skeleton";
import { Page } from "@/ui";

/**
 * שלד הטעינה של המצפן. הוא בתיקיית קבוצה משלו, (compass), כדי שיחול על מסך הבית
 * בלבד; שאר המסכים מקבלים את השלד הכללי שב-‎(app)/loading.tsx או שלד משלהם.
 */
export default function Loading() {
  return (
    <Page>
      <CompassSkeleton />
    </Page>
  );
}
