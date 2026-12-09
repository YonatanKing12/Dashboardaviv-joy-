/** ארבעת התפקידים (ARCHITECTURE סעיף 5.2). התפקיד נשמר ב-app_users, לא ב-metadata. */
export const ROLES = ["owner", "manager", "buyer", "agent"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "בעלים",
  manager: "מנהל סניף",
  buyer: "רכש",
  agent: "סוכן מכירות",
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** תפקידים שחייבים אימות דו-שלבי (ARCHITECTURE סעיף 5.1). */
export const MFA_REQUIRED_ROLES: readonly Role[] = ["owner", "manager"];

export function requiresMfa(role: Role): boolean {
  return MFA_REQUIRED_ROLES.includes(role);
}
