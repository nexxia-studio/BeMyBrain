// Curseurs nexxia-design : VARIANCE 2 · MOTION 1 · DENSITY 3 (baseline des pages d'état, comme /no-workspace).
// Page neutre d'un lien invalide : la même pour un lien inconnu, révoqué ou mal formé (aucune distinction).
import { getTranslations } from "next-intl/server";

export default async function GuestNotFound() {
  const t = await getTranslations("guest.invalid");

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-6 py-12">
      <h1 className="font-heading text-page-title">{t("title")}</h1>
      <p className="text-sm text-muted-foreground">{t("body")}</p>
    </main>
  );
}
