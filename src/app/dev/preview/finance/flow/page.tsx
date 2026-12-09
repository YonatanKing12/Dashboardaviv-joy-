import { FlowScreen } from "@/modules/finance/components/flow-screen";
import { todayInIsrael } from "@/modules/finance/domain/dates";
import { flowFixture } from "@/modules/finance/fixtures";
import { PREVIEW_BASE, PreviewShell } from "../shell";

export default function FlowPreview() {
  return (
    <PreviewShell>
      <FlowScreen data={flowFixture(todayInIsrael(new Date()))} base={PREVIEW_BASE} />
    </PreviewShell>
  );
}
