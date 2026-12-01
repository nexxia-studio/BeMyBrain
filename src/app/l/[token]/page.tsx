// Curseurs nexxia-design : VARIANCE 2 · MOTION 1 · DENSITY 5. Écran de l'invité (tâche 34) : ajouter et cocher.
// Mobile d'abord : une colonne bornée (`max-w-3xl`), rayons en creux `pill-track`, lignes claires, comme /lists/shopping.
// Le rendu des rayons et les écritures sont dans `GuestList` (client). Aucune animation, image ni lien : rien
// ne sort de la page.
// JETON : lu de l'URL (`params`), lié ici aux Server Actions (`bind`) : le client reçoit des fonctions déjà liées
// et ne lit le jeton nulle part (aucun attribut, aucun texte affiché). Le jeton est pourtant en clair dans la
// charge de la page (`__next_f` : paramètres de route, et `$$bound` de React Flight pour `.bind`, non chiffré),
// comme dans l'URL : accepté, car le jeton est la capacité du visiteur (réponse `no-store`, référent
// `no-referrer`, Sentry masque /l/<jeton>, la page n'a ni lien sortant ni ressource externe). Un onglet resté
// ouvert sur un ancien déploiement échoue : les identifiants d'action changent à chaque build (« Pas
// enregistré, réessaie » voulu). Limites : voir l'en-tête de `GuestList.tsx`.
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { GuestList } from "@/components/shopping/GuestList";
import { displayListName } from "@/modules/shopping/list-name";

import { addGuestItem, setGuestChecked } from "./actions";
import { toGuestAisles } from "./guest-view";
import { loadGuestList } from "./load";
import { getGuestRealtimeToken } from "./realtime-token";

export default async function GuestListPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const [loaded, t] = await Promise.all([
    loadGuestList(token),
    getTranslations("guest"),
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

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-grid px-page py-8">
      <h1 className="font-heading text-page-title">
        {displayListName(loaded.list.name, t("defaultListName"))}
      </h1>
      <GuestList
        aisles={toGuestAisles(loaded.list)}
        rev={loaded.list.rev}
        addItem={addGuestItem.bind(null, token)}
        setChecked={setGuestChecked.bind(null, token)}
        getToken={getGuestRealtimeToken.bind(null, token)}
      />
    </main>
  );
}
