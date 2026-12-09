/** נקודת הכניסה לקוד שרת. קוד לקוח מייבא ישירות מ-roles או מ-permissions. */
export { getCurrentUser, type CurrentUser } from "./current-user";
export {
  requireUser,
  requireRole,
  requireModule,
  requireLinkSession,
  LOGIN_PATH,
  MFA_PATH,
  FORBIDDEN_PATH,
  type LinkSession,
} from "./guards";
export { ROLES, ROLE_LABELS, type Role } from "./roles";
export { MODULES, canAccess, modulesFor, homePathFor, type ModuleKey } from "./permissions";
