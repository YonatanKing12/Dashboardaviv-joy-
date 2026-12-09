import { cx } from "@/lib/cx";

/** מלבן טעינה. קובעים גודל במחלקות (h-6 w-32), כך שהוא תופס את מקום התוכן שיגיע. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cx("ui-skeleton block", className)} />;
}

/** כמה שורות טקסט בטעינה. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cx("flex flex-col gap-2.5", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cx("h-4", i === lines - 1 ? "w-3/5" : "w-full")} />
      ))}
    </span>
  );
}

/** שלד של מסך שלם: כותרת, מספר מרכזי ורשימה. משמש ב-loading.tsx. */
export function PageSkeleton() {
  return (
    <div role="status" aria-label="טוען" className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-11 w-52" />
      </div>
      <div className="flex flex-col gap-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-6">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}
