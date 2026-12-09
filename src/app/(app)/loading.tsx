import { CompassSkeleton } from "@/modules/dashboard/components/compass-skeleton";
import { Page } from "@/ui";

export default function Loading() {
  return (
    <Page>
      <CompassSkeleton />
    </Page>
  );
}
