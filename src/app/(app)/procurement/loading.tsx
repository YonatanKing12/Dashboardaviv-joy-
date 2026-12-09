import { Page, Skeleton } from "@/ui";

/** שלד שדומה למסכי הרכש: שורת ניווט, משפט ראשי, ורשימה של שורות עם סכום בקצה. */
export default function Loading() {
  return (
    <Page>
      <div role="status" aria-label="טוען" className="flex flex-col gap-8">
        <div className="flex gap-6 border-b border-line pb-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-4 w-16" />
          ))}
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-8 w-64 max-w-full" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className="flex flex-col">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center justify-between gap-6 border-b border-line py-4">
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-2/5" />
                <Skeleton className="h-3 w-1/4" />
              </div>
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      </div>
    </Page>
  );
}
