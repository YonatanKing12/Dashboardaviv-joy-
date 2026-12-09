import Link from "next/link";
import { EmptyState, Page, Section } from "@/ui";
import { SettingsIcon } from "@/ui/icons";
import { rangeHint, settingInputValue, SETTINGS_OWNED_ELSEWHERE, splitSettings } from "../domain/general-settings";
import type { SettingRow } from "../types";
import type { SaveAction } from "./form-parts";
import { BackLink } from "./parts";
import { SettingForm } from "./setting-form";

type GeneralScreenProps = { basePath: string; settings: SettingRow[]; action: SaveAction };

export function GeneralScreen({ basePath, settings, action }: GeneralScreenProps) {
  const { here } = splitSettings(settings);

  return (
    <Page>
      <BackLink href={basePath}>הגדרות</BackLink>

      <Section title="הגדרות כלליות">
        {here.length === 0 ? (
          <EmptyState icon={<SettingsIcon />} title="אין כאן הגדרות לעריכה">
            <p>כל ההגדרות הקיימות שייכות למסכים אחרים ונערכות שם.</p>
          </EmptyState>
        ) : (
          <div className="flex flex-col divide-y divide-line">
            {here.map((setting) => (
              <SettingForm
                key={`${setting.key}:${settingInputValue(setting)}`}
                setting={{
                  key: setting.key,
                  label: setting.label,
                  type: setting.value_type,
                  value: settingInputValue(setting),
                  unit: setting.unit,
                  hint: rangeHint(setting),
                }}
                action={action}
              />
            ))}
          </div>
        )}
      </Section>

      <p className="max-w-prose text-sm text-ink-muted">
        הגדרות של מסך מסוים נערכות בתוך המסך עצמו:{" "}
        {SETTINGS_OWNED_ELSEWHERE.map((owner, index) => (
          <span key={owner.prefix}>
            {index > 0 ? " ו" : ""}
            <Link href={owner.path} className="font-medium text-ink underline underline-offset-4">
              {owner.label}
            </Link>
          </span>
        ))}
        . כללי הבונוס והיעדים נמצאים במסך השכר.
      </p>
    </Page>
  );
}
