/** מחבר שמות מחלקות ומדלג על ערכים ריקים. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
