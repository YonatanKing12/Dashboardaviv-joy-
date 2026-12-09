import { ROLE_LABELS } from "@/lib/auth/roles";
import { formatDate } from "@/lib/format";
import { BackLink, Badge, ButtonLink, EmptyState, Notice, Page, Section } from "@/ui";
import { SettingsIcon } from "@/ui/icons";
import { storeLabel } from "../domain/stores";
import { sortUsers } from "../domain/users";
import type { AppUserRow, EmployeeRow, PendingAccount, StoreRow } from "../types";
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

function userDetail(user: AppUserRow, stores: StoreRow[]): string {
  const store = stores.find((s) => s.id === user.store_id);
  return store ? `${ROLE_LABELS[user.role]}, ${storeLabel(store)}` : ROLE_LABELS[user.role];
}

type UsersScreenProps = {
  basePath: string;
  users: AppUserRow[];
  stores: StoreRow[];
  /** null: למסך אין היום דרך לדעת מי נרשם ומחכה. */
  pending: PendingAccount[] | null;
};

export function UsersScreen({ basePath, users, stores, pending }: UsersScreenProps) {
  const sorted = sortUsers(users);
  const active = sorted.filter((u) => u.is_active);
  const inactive = sorted.filter((u) => !u.is_active);
  const newHref = `${basePath}/users/new`;

  return (
    <Page>
      <BackLink href={basePath}>הגדרות</BackLink>

      {pending && pending.length > 0 ? (
        <Section title="ממתינים לאישור">
          <p className="max-w-prose text-ink-muted">נרשמו ועוד לא קיבלו תפקיד. עד שתאשר, הם לא רואים שום דבר.</p>
          <RowList label="חשבונות שממתינים לאישור">
            {pending.map((account) => (
              <RowLink
                key={account.user_id}
                href={`${newHref}?account=${account.user_id}`}
                title={account.email ?? "חשבון בלי כתובת אימייל"}
                detail={`נרשם ב-${formatDate(account.created_at)}`}
                aside={<Badge tone="warning">ממתין</Badge>}
              />
            ))}
          </RowList>
        </Section>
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
                detail={userDetail(user, stores)}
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
                detail={userDetail(user, stores)}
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
  action: SaveAction;
};

export function UserEditScreen({ basePath, user, users, stores, employees, actorId, action }: UserEditScreenProps) {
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
      </Lede>

      <UserForm
        user={formUser}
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
          .map((p) => ({ id: p.user_id, label: p.email ?? `חשבון מ-${formatDate(p.created_at)}` }))
      : null;

  return (
    <Page>
      <BackLink href={backHref}>משתמשים</BackLink>
      <Lede title="מתן גישה לאדם חדש">בוחרים מה הוא רואה: תפקיד, סניף, ואיזה עובד הוא.</Lede>

      {pendingOptions ? null : (
        <Notice tone="neutral" title="קודם צריך חשבון כניסה">
          <ol className="flex list-decimal flex-col gap-1 ps-5">
            <li>מי שמתחזק את המערכת מזמין את האדם לפי כתובת האימייל שלו, ממערכת הכניסה.</li>
            <li>האדם מקבל אימייל וקובע לעצמו סיסמה.</li>
            <li>מעתיקים לכאן את מזהה החשבון שלו, ובוחרים תפקיד.</li>
          </ol>
        </Notice>
      )}

      <UserForm
        pending={pendingOptions}
        stores={storeOptions(stores)}
        employees={employeeOptions(employees, users, null)}
        action={action}
        backHref={backHref}
      />
    </Page>
  );
}
