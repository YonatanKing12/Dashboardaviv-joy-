import { Page, Skeleton } from "@/ui";

/** שלד של הטופס: כותרת, ארבעה שדות וכפתור. */
export default function PortalCellcomLoading() {
  return (
    <Page>
      <div className="flex w-full max-w-prose flex-col gap-5">
        <Skeleton className="h-7 w-48" />
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-14 w-full" />
          </div>
        ))}
        <Skeleton className="h-14 w-full" />
      </div>
    </Page>
  );
}
