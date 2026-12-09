import { Page, Skeleton } from "@/ui";

/** שלד שדומה למסך: ניווט, מספר מוביל ושניים תומכים, סינון ורשימה. */
export default function CellcomLoading() {
  return (
    <Page>
      <Skeleton className="h-11 w-64" />
      <div className="grid grid-cols-2 gap-x-8 gap-y-6 md:grid-cols-3">
        <div className="col-span-2 flex flex-col gap-2 md:col-span-1">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-11 w-24" />
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-7 w-28" />
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-7 w-28" />
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-7 w-24" />
        <div className="grid grid-cols-2 gap-3 md:flex">
          <Skeleton className="h-11 md:w-44" />
          <Skeleton className="h-11 md:w-44" />
        </div>
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    </Page>
  );
}
