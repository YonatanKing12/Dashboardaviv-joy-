/**
 * ערכת הצבעים: לפי העדפת המכשיר, אלא אם המשתמש בחר אחרת במתג.
 * הבחירה נשמרת במכשיר בלבד (localStorage). זו העדפת תצוגה, לא מידע.
 */
export const THEME_STORAGE_KEY = "compass-theme";

export type ThemePreference = "system" | "light" | "dark";

/** רץ ב-<head> לפני הציור הראשון, כדי שלא יהיה הבזק של הערכה הלא נכונה. */
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});var d=p==="dark"||(p!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"}catch(e){}})()`;
