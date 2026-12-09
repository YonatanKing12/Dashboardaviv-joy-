import { Page, Skeleton } from "@/ui";

/** שלד שדומה לטופס: קישור חזרה, כותרת, ושדות גדולים. */
export default function CellcomNewSaleLoading() {
  return (
    <Page>
      <Skeleton className="h-5 w-32" />
      <div className="flex w-full max-w-prose flex-col gap-5">
        <Skeleton className="h-7 w-48" />
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-14 w-full" />
          </div>
        ))}
      </div>
    </Page>
  );
}
