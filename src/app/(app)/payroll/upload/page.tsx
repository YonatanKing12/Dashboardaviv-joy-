import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { ButtonLink, EmptyState, Page } from "@/ui";
import { PayrollIcon } from "@/ui/icons";
import { MetricsUpload } from "@/modules/payroll/components/metrics-upload";
import { PeriodLine } from "@/modules/payroll/components/owner-screen";
import { OWNER_NAV, PayrollNav } from "@/modules/payroll/components/payroll-nav";
import { getUploadScreen } from "@/modules/payroll/queries";

export const metadata: Metadata = { title: "העלאת נתוני שכר" };

export default async function UploadPage() {
  await requireRole("owner");
  const screen = await getUploadScreen();
  const { period } = screen;

  return (
    <Page>
      <PayrollNav items={OWNER_NAV} current="/payroll/upload" />
      {period ? (
        <>
          <PeriodLine period={period} />
          <MetricsUpload screen={{ ...screen, period }} />
        </>
      ) : (
        <EmptyState
          icon={<PayrollIcon />}
          title="אין תקופה פעילה להעלות אליה"
          action={
            <ButtonLink variant="primary" href="/payroll/rules">
              לתקופות ולכללים
            </ButtonLink>
          }
        >
          <p>נתוני מכירות ושעות נשמרים תמיד בתקופה הפעילה. הפעילו תקופה, ואז העלו את הנתונים שלה.</p>
        </EmptyState>
      )}
    </Page>
  );
}
