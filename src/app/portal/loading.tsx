import { Page, Skeleton } from "@/ui";

/** שלד שדומה לאזור האישי: מספר גדול, פס התקדמות ושורות יעדים. */
export default function Loading() {
  return (
    <Page>
      <div role="status" aria-label="טוען" className="mx-auto flex w-full max-w-prose flex-col gap-8">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-14 w-44" />
          <Skeleton className="h-4 w-64" />
        </div>
        <Skeleton className="h-3.5 w-full rounded-full" />
        <Skeleton className="h-11 w-full" />
        <div className="flex flex-col gap-6">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2.5">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-2 w-full rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </Page>
  );
}
