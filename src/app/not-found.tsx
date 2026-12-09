import { ButtonLink } from "@/ui";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[26rem] flex-col justify-center px-5 py-10">
      <h1 className="text-2xl font-bold tracking-tight text-ink">המסך הזה לא קיים</h1>
      <p className="mt-2 text-ink-muted">ייתכן שהכתובת הוקלדה לא נכון, או שהמסך הוסר.</p>
      <ButtonLink href="/" variant="primary" className="mt-8 self-start">
        למסך הבית
      </ButtonLink>
    </main>
  );
}
