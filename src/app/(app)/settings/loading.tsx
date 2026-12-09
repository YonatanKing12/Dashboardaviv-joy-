import { Page, Skeleton } from "@/ui";

/** שלד שדומה לעמודי ההגדרות: שורת כותרת ורשימת שורות עם קו ביניהן. */
export default function SettingsLoading() {
  return (
    <Page>
      <div role="status" aria-label="טוען" className="flex flex-col gap-6">
        <Skeleton className="h-5 w-40" />
        <div className="flex max-w-prose flex-col divide-y divide-line border-y border-line">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2 py-4">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3.5 w-56" />
            </div>
          ))}
        </div>
      </div>
    </Page>
  );
}
