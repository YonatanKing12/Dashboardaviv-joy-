/** בונה כתובת עם פרמטרים, ומדלג על ערכים ריקים. */
export function hrefWith(path: string, params: Record<string, string | number | null | undefined | false>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === false || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}
