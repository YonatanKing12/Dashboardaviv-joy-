import { notFound } from "next/navigation";
import type { ReactNode } from "react";

/** קטלוג העיצוב קיים רק בהרצת פיתוח. בכל סביבה אחרת הנתיב מחזיר 404. */
export default function DevLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <>{children}</>;
}
