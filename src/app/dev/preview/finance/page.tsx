import { redirect } from "next/navigation";
import { PREVIEW_BASE } from "./shell";

/** ‎/dev/preview/finance מפנה לתצוגה המקדימה של מסך השיקים, כמו ‎/finance במערכת. */
export default function FinancePreview() {
  redirect(`${PREVIEW_BASE}/checks`);
}
