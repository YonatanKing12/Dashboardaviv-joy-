import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { AuditScreen } from "@/modules/settings/components/audit";
import { LoadError } from "@/modules/settings/components/parts";
import { parseAuditFilters } from "@/modules/settings/domain/audit";
import { getAuditPage, getDirectory } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "יומן פעולות" };

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ who?: string; kind?: string; page?: string; all?: string }>;
}) {
  await requireModule("settings");
  const filters = parseAuditFilters(await searchParams);
  const [result, directory] = await Promise.all([getAuditPage(filters), getDirectory()]);

  if (!result.ok) {
    return (
      <Page>
        <LoadError message={result.message} retryHref="/settings/audit" />
      </Page>
    );
  }
  return (
    <AuditScreen basePath="/settings" result={result.data} directory={directory.ok ? directory.data : []} filters={filters} />
  );
}
