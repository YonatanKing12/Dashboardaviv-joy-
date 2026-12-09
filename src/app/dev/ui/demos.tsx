"use client";

import { useState } from "react";
import { Button, Dialog, Field, Input, Select, Tabs, useToast } from "@/ui";

export function DialogDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>פתיחת חלון</Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="העברה לסניף אחר"
        description="בטלפון זה גיליון שעולה מלמטה; במחשב חלון ממורכז."
        footer={
          <>
            <Button onClick={() => setOpen(false)}>ביטול</Button>
            <Button variant="primary" onClick={() => setOpen(false)}>
              אישור ההעברה
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="לאיזה סניף">
            <Select defaultValue="">
              <option value="" disabled>
                בחירת סניף
              </option>
              <option>סניף לדוגמה א</option>
              <option>סניף לדוגמה ב</option>
            </Select>
          </Field>
          <Field label="כמות" hint="עד 12 יחידות במלאי">
            <Input numeric defaultValue="4" />
          </Field>
        </div>
      </Dialog>
    </>
  );
}

export function ToastDemo() {
  const { toast } = useToast();
  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => toast({ title: "ההחלטה נשמרה", tone: "positive" })}>הודעת הצלחה</Button>
      <Button onClick={() => toast({ title: "הקובץ התקבל", description: "העיבוד ייקח כדקה." })}>הודעה רגילה</Button>
      <Button
        onClick={() =>
          toast({ title: "השמירה נכשלה", description: "אין חיבור לשרת. השינוי לא נשמר.", tone: "danger" })
        }
      >
        הודעת שגיאה
      </Button>
    </div>
  );
}

export function TabsDemo() {
  return (
    <Tabs
      label="דוגמה ללשוניות"
      tabs={[
        { id: "today", label: "דורש החלטה", content: <p className="text-ink-muted">התוכן של הלשונית הראשונה.</p> },
        { id: "week", label: "השבוע", content: <p className="text-ink-muted">התוכן של הלשונית השנייה.</p> },
        { id: "done", label: "טופלו", content: <p className="text-ink-muted">התוכן של הלשונית השלישית.</p> },
      ]}
    />
  );
}
