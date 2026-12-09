import { Skeleton } from "@/ui";

/** שלד שדומה למסך ההעברות: לשוניות, מספר מרכזי, ושתי קבוצות של שורות. */
export function WarehouseSkeleton() {
  return (
    <div role="status" aria-label="טוען" className="flex flex-col gap-8">
      <div className="flex gap-5 border-b border-line pb-3">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-5 w-32" />
      </div>
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-11 w-24" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      {[0, 1].map((group) => (
        <div key={group} className="flex flex-col gap-4">
          <Skeleton className="h-6 w-32" />
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center justify-between gap-6">
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-3 w-2/5" />
              </div>
              <Skeleton className="h-6 w-8" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
