// Curseurs nexxia-design : VARIANCE 2 · MOTION 1 · DENSITY 5. Écran invité minimal (tâche 28) ; l'écran complet
// (ajout, cochage, pastille, synchro) vient à la tâche 34.
// Mobile d'abord : une colonne bornée (`max-w-3xl`), rayons en creux `pill-track`, lignes claires, comme /lists/shopping.
// Serveur seulement, sans animation, sans image ni lien : rien ne sort de la page. Le jeton ne figure dans aucun
// attribut ni texte affiché ; il est lu de l'URL pour la requête de lecture. Next l'inscrit pourtant dans les
// données en ligne de la page (`__next_f`, paramètres de route) : sans effet, la réponse est `no-store` et le
// référent `no-referrer`, la page n'a ni lien sortant ni ressource externe.
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import {
  TASK_LIST_ROW_SURFACE_CLASSES,
  TASK_ROWS_CLASSES,
  TASK_SECTION_CLASSES,
  TASK_SECTION_HEADER_CLASSES,
  TASK_SECTION_HEADING_TEXT,
} from "@/components/tasks/task-list-layout";
import { cn } from "@/lib/utils";

import { toGuestAisles } from "./guest-view";
import { loadGuestList } from "./load";

export default async function GuestListPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const [loaded, t, tAisles] = await Promise.all([
    loadGuestList(token),
    getTranslations("guest"),
    getTranslations("shopping.aisles"),
  ]);

  // Lien mal formé, inconnu ou révoqué : le même 404 (`[token]/not-found.tsx`), sans distinction.
  if (loaded.status === "invalid") notFound();
  // Panne : page neutre, ni 404 ni détail.
  if (loaded.status !== "ok") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-6 py-12">
        <h1 className="font-heading text-page-title">
          {t("unavailable.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("unavailable.body")}</p>
      </main>
    );
  }

  const aisles = toGuestAisles(loaded.list);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-grid px-page py-8">
      <h1 className="font-heading text-page-title">{loaded.list.name}</h1>
      {aisles.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        aisles.map((aisle) => (
          <section
            key={aisle.aisleKey}
            aria-labelledby={`guest-aisle-${aisle.aisleKey}`}
            className={TASK_SECTION_CLASSES}
          >
            <div className={TASK_SECTION_HEADER_CLASSES}>
              <h2
                id={`guest-aisle-${aisle.aisleKey}`}
                className={cn(
                  TASK_SECTION_HEADING_TEXT,
                  "text-foreground uppercase",
                )}
              >
                {tAisles(aisle.aisleKey)}
              </h2>
            </div>
            <ul className={TASK_ROWS_CLASSES}>
              {aisle.items.map((item) => {
                const checked = item.checkedAt !== null;
                return (
                  <li
                    key={item.id}
                    className={cn(
                      "flex min-h-11 items-center gap-3 rounded-lg px-3.5 py-2.5 text-body break-words",
                      TASK_LIST_ROW_SURFACE_CLASSES,
                      checked
                        ? "text-muted-foreground line-through"
                        : "text-foreground",
                    )}
                  >
                    {item.label}
                    {checked ? (
                      <span className="sr-only">{t("checked")}</span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </main>
  );
}
