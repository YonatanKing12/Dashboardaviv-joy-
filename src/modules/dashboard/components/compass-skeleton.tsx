import { Skeleton } from "@/ui";

/** שלד הטעינה של המצפן: אותו מבנה כמו המסך, כדי שהתוכן לא יקפוץ כשהוא מגיע. */
export function CompassSkeleton() {
  return (
    <div role="status" aria-label="טוען" className="flex flex-col gap-8">
      <div className="flex items-center justify-between gap-4">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-6 w-36" />
      </div>
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-11 w-56" />
        <Skeleton className="h-2 w-full" />
        <div className="flex items-end justify-between">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-36" />
        </div>
      </div>
      <div className="flex flex-col gap-5 md:flex-row md:gap-8">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="flex flex-1 items-center justify-between gap-6 md:flex-col md:items-start md:gap-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-6 w-20" />
          </div>
        ))}
      </div>
      <Skeleton className="h-36 w-full" />
      <div className="flex flex-col gap-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-6">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-4 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}
