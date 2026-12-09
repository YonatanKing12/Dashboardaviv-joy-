import Link from "next/link";
import { formatDate } from "@/lib/format";
import { BackLink, Badge, Button, ButtonLink, EmptyState, Input, Page, Pager, Section } from "@/ui";
import { PayrollIcon } from "@/ui/icons";
import { isFromComax, jobRoleLabel } from "../domain/employees";
import { storeLabel } from "../domain/stores";
import type { AppUserRow, EmployeeRow, Paged, StoreRow } from "../types";
import { EmployeeForm } from "./employee-form";
import type { Option, SaveAction } from "./form-parts";
import { Lede, RowLink, RowList } from "./parts";

function storeOptions(stores: StoreRow[]): Option[] {
  return stores.filter((s) => s.is_active && s.kind !== "unclassified").map((s) => ({ id: s.id, label: storeLabel(s) }));
}

type EmployeesScreenProps = {
  basePath: string;
  result: Paged<EmployeeRow>;
  stores: StoreRow[];
  /** מזהי העובדים שכבר מקושרים למשתמש. */
  linkedEmployeeIds: number[];
  search: string;
  showInactive: boolean;
};

export function EmployeesScreen({ basePath, result, stores, linkedEmployeeIds, search, showInactive }: EmployeesScreenProps) {
  const listHref = `${basePath}/employees`;
  const hrefFor = (page: number) => {
    const query = new URLSearchParams();
    if (search) query.set("q", search);
    if (showInactive) query.set("inactive", "1");
    if (page > 1) query.set("page", String(page));
    const text = query.toString();
    return text ? `${listHref}?${text}` : listHref;
  };
  const filtered = search !== "" || showInactive;

  return (
    <Page>
      <BackLink href={basePath}>הגדרות</BackLink>

      <Section
        title="עובדים"
        aside={
          <ButtonLink href={`${listHref}/new`} size="sm">
            הוספת עובד
          </ButtonLink>
        }
      >
        <p className="max-w-prose text-ink-muted">
          העובדים מגיעים מקומקס. כאן משלימים מה שקומקס לא יודע: סניף, תפקיד בעבודה, ומי כבר לא עובד.
        </p>

        <form action={listHref} method="get" role="search" className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Input
            name="q"
            type="search"
            defaultValue={search}
            placeholder="חיפוש לפי שם"
            aria-label="חיפוש עובד לפי שם"
            className="sm:max-w-xs"
          />
          <label className="flex min-h-touch cursor-pointer items-center gap-2.5 text-sm text-ink">
            <input type="checkbox" name="inactive" value="1" defaultChecked={showInactive} className="size-5 accent-accent" />
            גם מי שלא פעיל
          </label>
          <Button type="submit" size="sm">
            חיפוש
          </Button>
        </form>

        {result.rows.length === 0 ? (
          <EmptyState
            icon={<PayrollIcon />}
            title={filtered ? "לא נמצאו עובדים" : "עוד אין עובדים"}
            action={
              filtered ? (
                <ButtonLink href={listHref}>ניקוי החיפוש</ButtonLink>
              ) : undefined
            }
          >
            {filtered ? (
              <p>אין עובד שמתאים לחיפוש. נסה שם אחר, או סמן גם את מי שלא פעיל.</p>
            ) : (
              <p>העובדים ייטענו מקומקס בריצה הלילית הראשונה. עובד שאינו בקומקס אפשר להוסיף כבר עכשיו.</p>
            )}
          </EmptyState>
        ) : (
          <RowList label="עובדים">
            {result.rows.map((employee) => {
              const store = stores.find((s) => s.id === employee.store_id);
              return (
                <RowLink
                  key={employee.id}
                  href={`${listHref}/${employee.id}`}
                  title={employee.full_name}
                  detail={`${jobRoleLabel(employee.job_role)}, ${store ? storeLabel(store) : "בלי סניף"}`}
                  muted={!employee.is_active}
                  aside={
                    <>
                      {linkedEmployeeIds.includes(employee.id) ? <Badge tone="positive">יש משתמש</Badge> : null}
                      {employee.is_active ? null : <Badge>לא פעיל</Badge>}
                    </>
                  }
                />
              );
            })}
          </RowList>
        )}

        <Pager page={result.page} hasNext={result.hasNext} hrefFor={hrefFor} />
      </Section>
    </Page>
  );
}

type EmployeeEditScreenProps = {
  basePath: string;
  /** בלי עובד: טופס הוספה. */
  employee?: EmployeeRow;
  stores: StoreRow[];
  /** המשתמש שמקושר לעובד הזה, אם יש. */
  linkedUser?: Pick<AppUserRow, "user_id" | "display_name" | "is_active">;
  action: SaveAction;
};

export function EmployeeEditScreen({ basePath, employee, stores, linkedUser, action }: EmployeeEditScreenProps) {
  const backHref = `${basePath}/employees`;
  const fromComax = employee ? isFromComax(employee) : false;

  return (
    <Page>
      <BackLink href={backHref}>עובדים</BackLink>
      {employee ? (
        <Lede title={employee.full_name}>
          {fromComax ? (
            employee.comax_agent_code ? (
              <>
                מגיע מקומקס, מספר סוכן <span className="num">{employee.comax_agent_code}</span>.
              </>
            ) : (
              "מגיע מקומקס."
            )
          ) : (
            "נוסף ידנית. לא קיים בקומקס."
          )}
          {employee.left_on ? ` סיים לעבוד ב-${formatDate(employee.left_on)}.` : ""}
        </Lede>
      ) : (
        <Lede title="הוספת עובד">למי שאינו סוכן בקומקס, למשל נהג או מנקה. סוכנים מגיעים מקומקס לבד.</Lede>
      )}

      <EmployeeForm
        employee={
          employee
            ? {
                id: employee.id,
                fullName: employee.full_name,
                jobRole: employee.job_role,
                storeId: employee.store_id,
                isActive: employee.is_active,
                hiredOn: employee.hired_on,
                leftOn: employee.left_on,
                fromComax,
              }
            : undefined
        }
        stores={storeOptions(stores)}
        action={action}
        backHref={backHref}
      />

      {employee ? (
        <Section title="כניסה למערכת">
          {linkedUser ? (
            <p className="max-w-prose text-ink-muted">
              מקושר למשתמש{" "}
              <Link href={`${basePath}/users/${linkedUser.user_id}`} className="font-medium text-ink underline underline-offset-4">
                {linkedUser.display_name}
              </Link>
              {linkedUser.is_active ? "." : ", שמושבת כרגע."}
            </p>
          ) : (
            <p className="max-w-prose text-ink-muted">
              אין לעובד הזה משתמש. כדי שייכנס למערכת, נותנים לו גישה במסך{" "}
              <Link href={`${basePath}/users`} className="font-medium text-ink underline underline-offset-4">
                המשתמשים
              </Link>{" "}
              ובוחרים אותו שם כעובד.
            </p>
          )}
        </Section>
      ) : null}
    </Page>
  );
}
