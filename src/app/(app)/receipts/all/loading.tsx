import { ReceiptsNav } from "@/modules/receipts/components/receipts-nav";
import { Page, Skeleton } from "@/ui";

export default function Loading() {
  return (
    <Page>
      <ReceiptsNav current="all" />
      <div role="status" aria-label="טוען" className="flex flex-col gap-8">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-6">
              <Skeleton className="h-5 w-2/5" />
              <Skeleton className="h-5 w-24" />
            </div>
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-4 w-2/5" />
          </div>
        ))}
      </div>
    </Page>
  );
}
