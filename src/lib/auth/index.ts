/** נקודת הכניסה לקוד שרת. קוד לקוח מייבא ישירות מ-roles או מ-permissions. */
export { getCurrentUser, type CurrentUser } from "./current-user";
export { requireUser, requireRole, requireModule, LOGIN_PATH, MFA_PATH, FORBIDDEN_PATH } from "./guards";
export { ROLES, ROLE_LABELS, type Role } from "./roles";
export { MODULES, canAccess, modulesFor, homePathFor, type ModuleKey } from "./permissions";
