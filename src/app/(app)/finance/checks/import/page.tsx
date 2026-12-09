import type { Metadata } from "next";
import Link from "next/link";
import { requireModule } from "@/lib/auth";
import { CheckImport } from "@/modules/finance/components/check-import";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "ייבוא שיקים" };

export default async function CheckImportPage() {
  await requireModule("finance");
  return (
    <Page>
      <div className="flex flex-col gap-1">
        <Link href="/finance/checks" className="inline-flex min-h-touch items-center self-start text-sm font-medium text-ink-muted underline underline-offset-4 hover:text-ink">
          חזרה לשיקים
        </Link>
        <h2 className="text-2xl font-bold text-ink">ייבוא שיקים מקומקס</h2>
      </div>
      <CheckImport base="/finance" />
    </Page>
  );
}
