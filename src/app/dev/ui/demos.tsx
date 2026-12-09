"use client";

import { useState } from "react";
import { useAction, type ActionOutcome } from "@/lib/use-action";
import { Button, Dialog, Field, Input, Notice, Select, Tabs, useToast } from "@/ui";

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

/** פעולת דמה: מחכה רגע, ומצליחה או נכשלת לפי הבקשה. בלי שרת. */
function fakeAction(ok: boolean): Promise<ActionOutcome> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(ok ? { ok: true } : { ok: false, message: "הסכום גבוה מהתקרה. הקלד סכום עד 10,000 ₪." }), 700);
  });
}

export function ActionDemo() {
  const { run, pending, error, clearError } = useAction("ההגדרה נשמרה");
  return (
    <div className="flex max-w-prose flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" loading={pending} onClick={() => run(() => fakeAction(true))}>
          שמירה שמצליחה
        </Button>
        <Button loading={pending} onClick={() => run(() => fakeAction(false))}>
          שמירה שנכשלת
        </Button>
        {error ? (
          <Button variant="ghost" onClick={clearError}>
            ניקוי
          </Button>
        ) : null}
      </div>
      {error ? (
        <Notice tone="danger" role="alert">
          {error}
        </Notice>
      ) : null}
    </div>
  );
}
