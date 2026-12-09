"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button, useToast } from "@/ui";
import type { SaveReportAction } from "../types";

/** שומר את הרשימה כדוח ופותח אותו, כדי להתחיל לסמן מה בוצע. */
export function SaveReportButton({
  basePath,
  departmentId,
  action,
}: {
  basePath: string;
  departmentId: number | null;
  action: SaveReportAction;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();

  function save() {
    startTransition(async () => {
      const result = await action({ departmentId });
      if (!result.ok) {
        toast({ title: "הרשימה לא נשמרה", description: result.message, tone: "danger" });
        return;
      }
      toast({ title: "הרשימה נשמרה", description: "אפשר לסמן כל העברה שבוצעה.", tone: "positive" });
      router.push(`${basePath}/reports/${result.id}`);
    });
  }

  return (
    <Button variant="primary" loading={pending} onClick={save} className="w-full md:w-auto">
      שמירת הרשימה והתחלת איסוף
    </Button>
  );
}
