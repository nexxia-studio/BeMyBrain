"use client";

// Curseurs nexxia-design : VARIANCE 2 · MOTION 1 · DENSITY 5. Mobile d'abord (390 px) : une colonne bornée
// (`max-w-3xl`), rayons en creux `pill-track`, lignes claires, champ d'ajout collant en verre, comme /lists/shopping.
// Écran de l'invité (spec listes, « Partage ») : AJOUTER et COCHER, rien d'autre. Aucun menu, aucune poignée,
// aucun bouton de suppression, de renommage, de vidage ni de changement de rayon n'existe ici ; la base ne
// l'accorde pas non plus (`app_guest`). Aucune animation (pas de réordonnancement : l'ordre vient du rendu serveur).
// JETON DU LIEN : ce composant ne le reçoit pas. La page (serveur) lie le jeton aux Server Actions
// (`addGuestItem.bind(null, token)`) et passe `addItem`, `setChecked` et `getToken` déjà liés : Next chiffre les
// arguments liés dans la charge Flight, le navigateur n'a jamais le jeton en clair comme valeur de prop ; il ne
// figure dans aucun attribut, aucun stockage, aucun journal. Limites : (1) le jeton reste dans l'URL de la page
// (le lien lui-même) et dans les paramètres de route inscrits par Next dans la page, voir `page.tsx` ; (2) le
// chiffrement des arguments liés dépend de la clé d'actions de Next (aléatoire par build sans
// NEXT_SERVER_ACTIONS_ENCRYPTION_KEY, stable pour un déploiement) : un onglet resté ouvert sur un ancien
// déploiement voit son action échouer, l'écran affiche alors « Pas enregistré, réessaie » ; (3) quiconque a le
// lien a le jeton, c'est le modèle (révoquer le change).
// Props des articles limitées à `id`, `label`, `aisleKey`, `checkedAt`, `addedByGuest` (la page n'envoie rien d'autre :
// ni `rev` d'article, ni identifiant de liste, de workspace ou de canal).
// Cocher : optimiste, `useOptimistic` pose la coche dans le geste, avant tout `await` ; échec (refus, panne,
// pare-feu : `settleAction`, jamais un `catch {}` nu) → retour à l'état d'avant et « Pas enregistré, réessaie. ».
// Un article n'a jamais deux appels en vol. Succès : `router.refresh()` dans la transition apporte l'état enregistré.
// Article disparu (GL006) : message « retiré » non bloquant (`role="status"`), relecture, jamais d'écran d'erreur.
// Synchro : `ShoppingSyncProvider` (tâche 31) avec le jeton Ably de l'invité, relecture par `router.refresh()`.
import { ShoppingBasket } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useOptimistic, useRef, useState, useTransition } from "react";

import { settleAction } from "@/lib/settle-action";
import type { RealtimeTokenResult } from "@/modules/shopping/realtime-token-result";
import type { AisleGroup, ShoppingItem } from "@/modules/shopping/list-view";

import {
  TASK_ROWS_CLASSES,
  TASK_SECTION_CLASSES,
  TASK_SECTION_HEADER_CLASSES,
  TASK_SECTION_HEADING_TEXT,
} from "../tasks/task-list-layout";
import { GuestAddField } from "./GuestAddField";
import { ShoppingItemRow } from "./ShoppingItemRow";
import { ShoppingSyncProvider } from "./ShoppingSyncProvider";

/** Issue d'une Server Action invitée (forme de `GuestActionResult`, sans importer le code serveur). */
export type GuestWriteResult =
  { ok: true; rev: number } | { ok: false; code: string };

type GuestListProps = {
  aisles: AisleGroup[];
  /** `rev` de la liste rendue par le serveur (référence de la synchro). */
  rev: number;
  /** Actions liées au jeton côté serveur : le composant ne connaît pas le jeton. */
  addItem: (label: string) => Promise<GuestWriteResult>;
  setChecked: (itemId: string, checked: boolean) => Promise<GuestWriteResult>;
  getToken: () => Promise<RealtimeTokenResult>;
};

type Toggle = { itemId: string; checked: boolean };

function applyToggle(
  aisles: readonly AisleGroup[],
  { itemId, checked }: Toggle,
): AisleGroup[] {
  return aisles.map((aisle) => ({
    ...aisle,
    items: aisle.items.map((i) =>
      i.id === itemId ? { ...i, checkedAt: checked ? new Date() : null } : i,
    ),
  }));
}

function without(ids: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(ids);
  next.delete(id);
  return next;
}

export function GuestList({
  aisles,
  rev,
  addItem,
  setChecked,
  getToken,
}: GuestListProps) {
  const t = useTranslations("guest");
  const tList = useTranslations("shopping.list");
  const tAisles = useTranslations("shopping.aisles");
  const router = useRouter();
  const [shown, applyOptimistic] = useOptimistic(aisles, applyToggle);
  const [, startTransition] = useTransition();
  const [failedIds, setFailedIds] = useState<ReadonlySet<string>>(new Set());
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const inFlight = useRef(new Set<string>());

  /** Message d'un refus attendu ; null pour une panne ou un refus sans message propre (« Pas enregistré »). */
  function messageOf(code: string): string | null {
    switch (code) {
      case "invalid-link":
        return t("errors.invalid-link");
      case "label-too-long":
        return t("errors.label-too-long");
      case "list-full":
        return t("errors.list-full");
      case "rate-limited":
        return t("errors.rate-limited");
      case "item-not-found":
        return t("errors.item-not-found");
      case "busy":
        return t("errors.busy");
      default:
        return null;
    }
  }

  async function submitAdd(label: string): Promise<string | null> {
    setNotice(null);
    const outcome = await settleAction(() => addItem(label));
    if (!outcome.ok) return tList("notSaved");
    if (outcome.value.ok) {
      router.refresh();
      return null;
    }
    const code = outcome.value.code;
    // Lien révoqué entre-temps : la relecture mène à la page « lien invalide ».
    if (code === "invalid-link") router.refresh();
    return messageOf(code) ?? tList("notSaved");
  }

  function toggle(item: ShoppingItem) {
    if (inFlight.current.has(item.id)) return;
    inFlight.current.add(item.id);
    const checked = item.checkedAt === null;
    setNotice(null);
    setFailedIds((ids) => without(ids, item.id));
    setSavingIds((ids) => new Set(ids).add(item.id));
    startTransition(async () => {
      applyOptimistic({ itemId: item.id, checked });
      const outcome = await settleAction(() => setChecked(item.id, checked));
      inFlight.current.delete(item.id);
      setSavingIds((ids) => without(ids, item.id));
      if (outcome.ok && outcome.value.ok) {
        router.refresh();
        return;
      }
      const code = outcome.ok && !outcome.value.ok ? outcome.value.code : null;
      if (code === "item-not-found" || code === "invalid-link") {
        // Article retiré (ou lien révoqué) : message sans blocage, puis relecture.
        setNotice(messageOf(code));
        router.refresh();
        return;
      }
      setFailedIds((ids) => new Set(ids).add(item.id));
      if (code !== null) setNotice(messageOf(code));
    });
  }

  const all = shown.flatMap((a) => a.items);
  const remaining = all.filter((i) => i.checkedAt === null).length;

  return (
    <ShoppingSyncProvider rev={rev} getToken={getToken}>
      <div className="flex flex-1 flex-col gap-grid">
        {all.length === 0 ? (
          <section className="glass flex w-full flex-col items-start gap-3 rounded-tile p-tile">
            <span className="flex size-11 items-center justify-center rounded-lg bg-row text-link">
              <ShoppingBasket
                aria-hidden="true"
                className="size-5.5"
                strokeWidth={2}
              />
            </span>
            <p className="max-w-prose text-body text-foreground">
              {t("empty")}
            </p>
          </section>
        ) : (
          <>
            <p aria-live="polite" className="px-1 text-small text-foreground">
              {remaining === 0
                ? tList("allChecked")
                : tList("progress", { remaining, total: all.length })}
            </p>
            {shown.map((aisle) => {
              const toBuy = aisle.items.filter(
                (i) => i.checkedAt === null,
              ).length;
              const headingId = `guest-aisle-${aisle.aisleKey}`;
              return (
                <section
                  key={aisle.aisleKey}
                  aria-labelledby={headingId}
                  className={TASK_SECTION_CLASSES}
                >
                  <div className={TASK_SECTION_HEADER_CLASSES}>
                    <h2
                      id={headingId}
                      className={`${TASK_SECTION_HEADING_TEXT} min-w-0 flex-1 text-foreground uppercase`}
                    >
                      {tAisles(aisle.aisleKey)}
                    </h2>
                    <span
                      className={`${TASK_SECTION_HEADING_TEXT} text-foreground`}
                    >
                      {toBuy === 0
                        ? tList("aisleAllChecked")
                        : tList("aisleToBuy", { count: toBuy })}
                    </span>
                  </div>
                  <ul className={TASK_ROWS_CLASSES}>
                    {aisle.items.map((item) => (
                      <li key={item.id}>
                        <ShoppingItemRow
                          item={item}
                          failed={failedIds.has(item.id)}
                          saving={savingIds.has(item.id)}
                          onToggle={toggle}
                          showGuestBadge={false}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </>
        )}
        {notice !== null && (
          <p role="status" className="px-1 text-small text-foreground">
            {notice}
          </p>
        )}
        <GuestAddField onSubmit={submitAdd} />
      </div>
    </ShoppingSyncProvider>
  );
}
