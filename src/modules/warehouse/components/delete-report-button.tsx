"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Dialog, useToast } from "@/ui";
import type { DeleteReportAction } from "../types";

export function DeleteReportButton({
  reportId,
  basePath,
  action,
}: {
  reportId: number;
  basePath: string;
  action: DeleteReportAction;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();

  function remove() {
    startTransition(async () => {
      const result = await action({ reportId });
      if (!result.ok) {
        toast({ title: "הדוח לא נמחק", description: result.message, tone: "danger" });
        return;
      }
      setOpen(false);
      toast({ title: "הדוח נמחק" });
      router.push(`${basePath}/reports`);
    });
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        מחיקת הדוח
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="למחוק את הדוח?"
        description="הרשימה והסימונים של מה שבוצע יימחקו. אי אפשר לשחזר."
        footer={
          <>
            <Button variant="danger" loading={pending} onClick={remove}>
              מחיקת הדוח
            </Button>
            <Button onClick={() => setOpen(false)}>ביטול</Button>
          </>
        }
      >
        <span />
      </Dialog>
    </>
  );
}
