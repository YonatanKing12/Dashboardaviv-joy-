/** קריאת פרמטרים מהכתובת, במקום אחד. ערך לא תקין הופך לברירת המחדל, לא לשגיאה. */
export type Search = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export function pageParam(search: Search): number {
  const n = Number(first(search.page));
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
}

export function viewParam<T extends string>(search: Search, allowed: readonly T[], fallback: T): T {
  const value = first(search.view);
  return allowed.includes(value as T) ? (value as T) : fallback;
}

export function idParam(value: string): number | null {
  return /^\d{1,9}$/.test(value) ? Number(value) : null;
}
