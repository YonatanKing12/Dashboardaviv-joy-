import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { SettingsHome } from "@/modules/settings/components/home";
import { summarizeDataStatus } from "@/modules/settings/domain/data-status";
import { buildAreas, buildAttention } from "@/modules/settings/domain/overview";
import { getDataStatus, getStores, getUsers } from "@/modules/settings/queries";

export const metadata: Metadata = { title: "הגדרות" };

export default async function SettingsPage() {
  await requireModule("settings");
  const [users, stores, status] = await Promise.all([getUsers(), getStores(), getDataStatus()]);

  // קריאה שנכשלה לא מפילה את העמוד: האזור שלה מוצג בלי משפט מצב, והקישור אליו עובד.
  const summary = status.ok ? summarizeDataStatus(status.data, new Date()) : null;
  const storeRows = stores.ok ? stores.data : null;

  return (
    <SettingsHome
      basePath="/settings"
      attention={buildAttention(storeRows, summary)}
      areas={buildAreas({ users: users.ok ? users.data : null, stores: storeRows, status: summary })}
    />
  );
}
