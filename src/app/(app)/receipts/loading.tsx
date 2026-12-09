import { ReceiptsNav } from "@/modules/receipts/components/receipts-nav";
import { Page, Skeleton } from "@/ui";

/** שלד בצורת המסך: כותרת, שני מספרים, ושורות עם ספירה לאחור. */
export default function Loading() {
  return (
    <Page>
      <ReceiptsNav current="today" />
      <div role="status" aria-label="טוען" className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-48" />
        </div>
        <div className="flex gap-10">
          <Skeleton className="h-12 w-28" />
          <Skeleton className="h-12 w-28" />
        </div>
        <div className="flex flex-col gap-6">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="flex items-start gap-4">
              <Skeleton className="size-14 shrink-0" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-5 w-3/5" />
                <Skeleton className="h-4 w-2/5" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </Page>
  );
}
