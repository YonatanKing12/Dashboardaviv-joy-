import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

/** מספר בתוך משפט: גופן המספרים, וכיוון שמור כדי שהסכום והסימן לא יתהפכו. */
export function Num({ children, className }: { children: ReactNode; className?: string }) {
  return <bdi className={cx("num", className)}>{children}</bdi>;
}
