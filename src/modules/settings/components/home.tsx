import { Page } from "@/ui";
import type { AttentionItem, SettingsArea } from "../domain/overview";
import { Notice, RowLink, RowList } from "./parts";


type SettingsHomeProps = {
  basePath: string;
  attention: AttentionItem[];
  areas: SettingsArea[];
};

/** עמוד הכניסה להגדרות: מה דורש טיפול, ואחריו קישור לכל אזור. */
export function SettingsHome({ basePath, attention, areas }: SettingsHomeProps) {
  return (
    <Page>
      {attention.length > 0 ? (
        <section aria-label="דורש טיפול" className="flex flex-col gap-3">
          {attention.map((item) => (
            <Notice
              key={item.key}
              tone={item.tone}
              title={item.title}
              action={{ href: `${basePath}${item.path}`, label: item.action }}
            >
              {item.detail}
            </Notice>
          ))}
        </section>
      ) : (
        <p className="text-ink-muted">אין כאן משהו שמחכה לטיפול.</p>
      )}

      <nav aria-label="אזורי ההגדרות">
        <RowList label="אזורי ההגדרות" className="max-w-prose">
          {areas.map((area) => (
            <RowLink key={area.path} href={`${basePath}${area.path}`} title={area.title} detail={area.summary} />
          ))}
        </RowList>
      </nav>
    </Page>
  );
}
