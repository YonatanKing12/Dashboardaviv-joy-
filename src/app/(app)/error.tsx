"use client";

import { Button, EmptyState, Page } from "@/ui";
import { AlertIcon } from "@/ui/icons";

/** מצב שגיאה משותף לכל המסכים. לא מציג פרטים טכניים; הם נרשמים בשרת. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Page>
      <EmptyState
        icon={<AlertIcon />}
        title="המסך לא נטען"
        action={
          <Button variant="primary" onClick={reset}>
            ניסיון נוסף
          </Button>
        }
      >
        <p>משהו השתבש בטעינת הנתונים. בדרך כלל ניסיון נוסף פותר את זה.</p>
        {error.digest ? (
          <p className="text-xs">
            אם זה חוזר, העבירו למנהל המערכת את הקוד <code className="num">{error.digest}</code>
          </p>
        ) : null}
      </EmptyState>
    </Page>
  );
}
