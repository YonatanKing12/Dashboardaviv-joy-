import type { ReactNode } from "react";
import { requiresMfa, ROLE_LABELS } from "@/lib/auth/roles";
import { formatDate } from "@/lib/format";
import { BackLink, Badge, ButtonLink, EmptyState, Notice, Page, Section } from "@/ui";
import { SettingsIcon } from "@/ui/icons";
import { storeLabel } from "../domain/stores";
import { accountInfoById, pendingNote, sortUsers } from "../domain/users";
import type { AccountInfo, AppUserRow, AuthAccountRow, EmployeeRow, PendingAccount, StoreRow } from "../types";
import type { Option, SaveAction } from "./form-parts";
import { Lede, RowLink, RowList } from "./parts";
import { UserForm, UserStatus } from "./user-form";

function storeOptions(stores: StoreRow[]): Option[] {
  return stores
    .filter((s) => s.is_active && (s.kind === "branch" || s.is_sales_point))
    .map((s) => ({ id: s.id, label: storeLabel(s) }));
}

/** העובדים לבחירה. עובד שכבר מקושר למשתמש אחר מוצג אבל אי אפשר לבחור בו. */
function employeeOptions(employees: EmployeeRow[], users: AppUserRow[], currentUserId: string | null): Option[] {
  const takenBy = new Map(users.filter((u) => u.employee_id !== null).map((u) => [u.employee_id, u]));
  return employees
    .filter((e) => e.is_active || takenBy.get(e.id)?.user_id === currentUserId)
    .map((e) => {
      const owner = takenBy.get(e.id);
      const taken = owner !== undefined && owner.user_id !== currentUserId;
      return { id: e.id, label: e.full_name, note: taken ? "כבר מקושר" : undefined, disabled: taken };
    });
}

/** תפקיד וסניף, ומתחתם כתובת האימייל כשהיא ידועה. */
function userDetail(user: AppUserRow, stores: StoreRow[], info: AccountInfo | undefined): ReactNode {
  const store = stores.find((s) => s.id === user.store_id);
  const role = store ? `${ROLE_LABELS[user.role]}, ${storeLabel(store)}` : ROLE_LABELS[user.role];
  if (!info?.email) return role;
  return (
    <>
      {role}
      <bdi dir="ltr" className="block text-end [overflow-wrap:anywhere]">
        {info.email}
      </bdi>
    </>
  );
}

/** האם האדם הפעיל אימות דו-שלבי בפועל. בלי נתון ממערכת הכניסה לא מוצג דבר. */
function mfaBadge(user: AppUserRow, info: AccountInfo | undefined): ReactNode {
  if (!info) return null;
  if (info.hasVerifiedMfa) return <Badge>דו-שלבי פעיל</Badge>;
  return requiresMfa(user.role) ? <Badge tone="warning">בלי דו-שלבי</Badge> : null;
}

type UsersScreenProps = {
  basePath: string;
  users: AppUserRow[];
  stores: StoreRow[];
  /** החשבונות במערכת הכניסה. null: הקריאה נכשלה, ואין אימייל, מצב דו-שלבי או רשימת ממתינים. */
  accounts: AuthAccountRow[] | null;
  /** מי נרשם ועוד לא קיבל גישה. null: הרשימה לא זמינה. */
  pending: PendingAccount[] | null;
};
export function UsersScreen({ basePath, users, stores, accounts, pending }: UsersScreenProps) {
  const info = accountInfoById(accounts ?? []);
  const missingMfa = users.filter((u) => u.is_active && requiresMfa(u.role) && info.get(u.user_id)?.hasVerifiedMfa === false).length;
  const sorted = sortUsers(users);
  const active = sorted.filter((u) => u.is_active);
  const inactive = sorted.filter((u) => !u.is_active);
  const newHref = `${basePath}/users/new`;

  return (
    <Page>
      <BackLink href={basePath}>הגדרות</BackLink>

      {pending && pending.length > 0 ? (
        <Section title="ממתינים לאישור">
          <p className="max-w-prose text-ink-muted">
            יש להם חשבון כניסה ועוד לא קיבלו תפקיד. עד שתאשר, הם לא רואים שום דבר. מי שהוזמן באימייל מופיע כאן
            מיד, גם לפני שקבע סיסמה, ואפשר לאשר אותו כבר עכשיו.
          </p>
          <RowList label="חשבונות שממתינים לאישור">
            {pending.map((account) => (
              <RowLink
                key={account.user_id}
                href={`${newHref}?account=${account.user_id}`}
                title={account.email ?? "חשבון בלי כתובת אימייל"}
                detail={pendingNote(
                  account.created_at ? formatDate(account.created_at) : null,
                  account.last_sign_in_at !== null,
                )}
                aside={<Badge tone="warning">ממתין</Badge>}
              />
            ))}
          </RowList>
        </Section>
      ) : null}

      {accounts === null ? (
        <Notice tone="neutral">
          רשימת החשבונות ממערכת הכניסה לא נטענה, ולכן לא מוצגים כאן כתובות אימייל, מצב האימות הדו-שלבי ומי ממתין לאישור. נסה לרענן את העמוד.
        </Notice>
      ) : null}
      {missingMfa > 0 ? (
        <Notice>
          {missingMfa === 1
            ? "משתמש אחד שחייב אימות דו-שלבי עוד לא הפעיל אותו. עד אז המערכת לא מציגה לו נתונים."
            : `${missingMfa} משתמשים שחייבים אימות דו-שלבי עוד לא הפעילו אותו. עד אז המערכת לא מציגה להם נתונים.`}
        </Notice>
      ) : null}
      <Section
        title="מי נכנס למערכת"
        aside={
          <ButtonLink href={newHref} variant="primary" size="sm">
            מתן גישה
          </ButtonLink>
        }
      >
        {active.length === 0 ? (
          <EmptyState icon={<SettingsIcon />} title="אין משתמשים פעילים">
            <p>הרשימה ריקה. ייתכן שהיא לא נטענה; נסה לרענן את העמוד.</p>
          </EmptyState>
        ) : (
          <RowList label="משתמשים פעילים">
            {active.map((user) => (
              <RowLink
                key={user.user_id}
                href={`${basePath}/users/${user.user_id}`}
                title={user.display_name}
                detail={userDetail(user, stores, info.get(user.user_id))}
                aside={mfaBadge(user, info.get(user.user_id))}
              />
            ))}
          </RowList>
        )}
      </Section>

      {inactive.length > 0 ? (
        <Section title="מושבתים">
          <RowList label="משתמשים מושבתים">
            {inactive.map((user) => (
              <RowLink
                key={user.user_id}
                href={`${basePath}/users/${user.user_id}`}
                title={user.display_name}
                detail={userDetail(user, stores, info.get(user.user_id))}
                muted
              />
            ))}
          </RowList>
        </Section>
      ) : null}
    </Page>
  );
}

type UserEditScreenProps = {
  basePath: string;
  user: AppUserRow;
  users: AppUserRow[];
  stores: StoreRow[];
  employees: EmployeeRow[];
  /** המזהה של מי שמחובר עכשיו. */
  actorId: string;
  /** מה שמערכת הכניסה יודעת על החשבון. null: הנתון לא זמין. */
  account: AccountInfo | null;
  action: SaveAction;
};
export function UserEditScreen({ basePath, user, users, stores, employees, actorId, account, action }: UserEditScreenProps) {
  const backHref = `${basePath}/users`;
  const isSelf = user.user_id === actorId;
  const formUser = {
    userId: user.user_id,
    displayName: user.display_name,
    role: user.role,
    storeId: user.store_id,
    employeeId: user.employee_id,
    isActive: user.is_active,
  };

  return (
    <Page>
      <BackLink href={backHref}>משתמשים</BackLink>
      <Lede title={user.display_name}>
        {user.is_active ? `יש לו גישה מאז ${formatDate(user.created_at)}.` : "מושבת. לא יכול להיכנס."}
        {account?.email ? (
          <>
            {" "}
            נכנס עם{" "}
            <bdi dir="ltr" className="[overflow-wrap:anywhere]">
              {account.email}
            </bdi>
            .
          </>
        ) : null}
        {account ? (account.lastSignInAt ? ` כניסה אחרונה: ${formatDate(account.lastSignInAt)}.` : " עוד לא נכנס אף פעם.") : null}
      </Lede>
      <UserForm
        user={formUser}
        mfaVerified={account ? account.hasVerifiedMfa : null}
        stores={storeOptions(stores)}
        employees={employeeOptions(employees, users, user.user_id)}
        isSelf={isSelf}
        action={action}
        backHref={backHref}
      />

      <Section title={user.is_active ? "השבתה" : "הפעלה מחדש"}>
        <UserStatus user={formUser} isSelf={isSelf} action={action} backHref={backHref} />
      </Section>

      <p className="max-w-prose text-sm text-ink-muted">
        סיסמאות לא מנוהלות כאן. כל אדם קובע ומחליף את הסיסמה שלו בעצמו, ואף אחד אחר לא רואה אותה.
      </p>
    </Page>
  );
}

type UserNewScreenProps = {
  basePath: string;
  users: AppUserRow[];
  stores: StoreRow[];
  employees: EmployeeRow[];
  pending: PendingAccount[] | null;
  /** חשבון שנבחר מרשימת הממתינים. */
  preselected?: string;
  action: SaveAction;
};

export function UserNewScreen({ basePath, users, stores, employees, pending, preselected, action }: UserNewScreenProps) {
  const backHref = `${basePath}/users`;
  const pendingOptions =
    pending && pending.length > 0
      ? [...pending]
          .sort((a, b) => Number(b.user_id === preselected) - Number(a.user_id === preselected))
          .map((p) => ({
            id: p.user_id,
            label: p.email ?? (p.created_at ? `חשבון בלי אימייל, מ-${formatDate(p.created_at)}` : "חשבון בלי אימייל"),
          }))
      : null;
  // שלושה מצבים: יש ממתינים (בוחרים מרשימה), אין ממתינים (אין למי לתת גישה),
  // או שהרשימה לא נטענה (נשארת הדבקת המזהה ביד).
  const nobodyWaiting = pending !== null && pending.length === 0;
  return (
    <Page>
      <BackLink href={backHref}>משתמשים</BackLink>
      <Lede title="מתן גישה לאדם חדש">בוחרים מה הוא רואה: תפקיד, סניף, ואיזה עובד הוא.</Lede>
      {nobodyWaiting ? (
        <Notice tone="neutral" title="אין חשבון שממתין לאישור">
          <p className="mb-1.5">כל מי שנרשם כבר קיבל גישה. כדי להוסיף אדם חדש:</p>
          <ol className="flex list-decimal flex-col gap-1 ps-5">
            <li>מי שמתחזק את המערכת מזמין את האדם לפי כתובת האימייל שלו, ממערכת הכניסה.</li>
            <li>האדם מקבל אימייל וקובע לעצמו סיסמה.</li>
            <li>חוזרים לכאן. החשבון שלו יופיע ברשימה, ובוחרים לו תפקיד.</li>
          </ol>
        </Notice>
      ) : null}
      {pending === null ? (
        <Notice tone="neutral" title="רשימת הממתינים לא נטענה">
          <p className="mb-1.5">אפשר לנסות לרענן את העמוד. אם זה דחוף, אפשר לתת גישה גם לפי מזהה החשבון:</p>
          <ol className="flex list-decimal flex-col gap-1 ps-5">
            <li>מי שמתחזק את המערכת מוצא את האדם ברשימת המשתמשים של מערכת הכניסה.</li>
            <li>מעתיקים לכאן את מזהה החשבון שלו, ובוחרים תפקיד.</li>
          </ol>
        </Notice>
      ) : null}
      {nobodyWaiting ? (
        <div>
          <ButtonLink href={backHref}>חזרה למשתמשים</ButtonLink>
        </div>
      ) : (
        <UserForm
          pending={pendingOptions}
          stores={storeOptions(stores)}
          employees={employeeOptions(employees, users, null)}
          action={action}
          backHref={backHref}
        />
      )}
    </Page>
  );
}
