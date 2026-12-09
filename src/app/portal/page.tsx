import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { Page } from "@/ui";
import { PortalView } from "@/modules/payroll/components/portal-view";
import { getPortalScreen } from "@/modules/payroll/queries";

export const metadata: Metadata = { title: "האזור שלי" };

/**
 * האזור האישי של העובד: איפה הוא עומד מול היעדים, כמה בונוס צבר ומה חסר למדרגה הבאה.
 * העובד מחובר בחשבון שלו (בלי קוד), ורואה רק את עצמו; ה-RLS אוכף.
 * רישום מכירת סלקום נמצא ב-‎/portal/cellcom (מודול הסלקום); כאן רק הקישור אליו.
 */
export default async function PortalPage() {
  await requireModule("portal");
  const screen = await getPortalScreen();

  return (
    <Page>
      <PortalView period={screen.period} own={screen.own} todayTargets={screen.todayTargets} />
    </Page>
  );
}
