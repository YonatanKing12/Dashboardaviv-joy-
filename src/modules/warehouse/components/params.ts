/** קריאת פרמטרים מהכתובת. כל ערך לא תקין נחשב כאילו לא נשלח. */
export type RawParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function idParam(params: RawParams, key: string): number | null {
  const text = first(params[key]);
  if (!text || !/^\d{1,9}$/.test(text)) return null;
  const value = Number(text);
  return value > 0 ? value : null;
}

export function pageParam(params: RawParams): number {
  return idParam(params, "page") ?? 1;
}

export function textParam(params: RawParams, key: string): string {
  return (first(params[key]) ?? "").trim();
}
