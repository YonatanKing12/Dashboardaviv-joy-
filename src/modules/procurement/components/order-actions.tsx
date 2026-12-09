"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button, DownloadLink, useToast } from "@/ui";
import { setOrderStatus } from "../actions";
import type { OrderStatus } from "../types";

/** הפעולות על הזמנה שמורה: הדפסה, ייצוא לאקסל, ומעבר מצב. */
export function OrderActions({ orderId, status, exportHref }: { orderId: number; status: OrderStatus; exportHref: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();

  function move(to: "sent" | "received" | "canceled", done: string) {
    start(async () => {
      const result = await setOrderStatus({ orderId, from: status, to });
      if (!result.ok) {
        toast({ title: "ההזמנה לא עודכנה", description: result.message, tone: "danger" });
        return;
      }
      toast({ title: done, tone: "positive" });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2 md:flex-row md:flex-wrap print:hidden">
      {status === "draft" ? (
        <Button variant="primary" loading={pending} onClick={() => move("sent", "ההזמנה סומנה כנשלחה")}>
          סימון כנשלחה לספק
        </Button>
      ) : null}
      {status === "sent" ? (
        <Button variant="primary" loading={pending} onClick={() => move("received", "ההזמנה סומנה כהתקבלה")}>
          סימון שהסחורה התקבלה
        </Button>
      ) : null}
      <Button onClick={() => window.print()}>הדפסה או שמירה כקובץ</Button>
      <DownloadLink href={exportHref}>ייצוא לאקסל</DownloadLink>
      {status === "draft" || status === "sent" ? (
        <Button variant="ghost" disabled={pending} onClick={() => move("canceled", "ההזמנה בוטלה")}>
          ביטול ההזמנה
        </Button>
      ) : null}
    </div>
  );
}
