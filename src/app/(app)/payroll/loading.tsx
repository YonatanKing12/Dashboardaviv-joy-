import { Page, Skeleton } from "@/ui";

/** שלד שדומה למסך השכר: ניווט, שורת תקופה, מספר מרכזי ורשימת עובדים. */
export default function Loading() {
  return (
    <Page>
      <div role="status" aria-label="טוען" className="flex flex-col gap-8">
        <div className="flex gap-4 border-b border-line pb-3">
          <Skeleton className="h-5 w-12" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-5 w-20" />
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-11 w-48" />
        </div>
        <div className="flex flex-col gap-5">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center justify-between gap-6">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      </div>
    </Page>
  );
}
