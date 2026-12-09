import type { ReactNode } from "react";
import { modulesFor, phoneNavFor, type ModuleDef } from "@/lib/auth/permissions";
import type { Role } from "@/lib/auth/roles";
import { formatDate } from "@/lib/format";
import { Header } from "./header";
import { BottomNav, SideRail, type NavItem } from "./nav";
import { UserMenu } from "./user-menu";

type AppShellProps = {
  user: { name: string; email: string | null; role: Role };
  /** התאריך האחרון שהנתונים נטענו בהצלחה, או null כשעוד לא נטענו. */
  dataAsOf: Date | null;
  signOutAction: () => Promise<void>;
  /** רק לתצוגה המקדימה ב-/dev: מציג את המעטפת כאילו זה הנתיב הנוכחי. */
  pathOverride?: string;
  children: ReactNode;
};

/**
 * מעטפת האפליקציה: ניווט תחתון בטלפון, סרגל צד צר במחשב, כותרת ותוכן.
 * הניווט נבנה ממפת ההרשאות לפי התפקיד; אין כאן רשימת קישורים נפרדת. גם הבחירה
 * מה גלוי בטלפון ומה מאחורי "עוד" מגיעה משם (phoneNavFor).
 */
export function AppShell({ user, dataAsOf, signOutAction, pathOverride, children }: AppShellProps) {
  const toItem = ({ key, path, label }: ModuleDef): NavItem => ({ key, path, label });
  const items = modulesFor(user.role).map(toItem);
  const phone = phoneNavFor(user.role);
  const hasNav = items.length > 1;

  return (
    <div className={hasNav ? "md:ps-rail" : undefined}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-3 focus:shadow-float"
      >
        דילוג לתוכן
      </a>
      {hasNav ? <SideRail items={items} pathOverride={pathOverride} /> : null}
      <Header
        pathOverride={pathOverride}
        freshness={dataAsOf ? formatDate(dataAsOf) : null}
        userMenu={<UserMenu name={user.name} email={user.email} role={user.role} signOutAction={signOutAction} />}
      />
      <main
        id="main"
        className={hasNav ? "pb-[calc(var(--spacing-bottom-nav)+env(safe-area-inset-bottom,0px))] md:pb-0" : undefined}
      >
        {children}
      </main>
      <BottomNav visible={phone.visible.map(toItem)} more={phone.more.map(toItem)} pathOverride={pathOverride} />
    </div>
  );
}
