"use client";

// Ajout du propriétaire (bouton rond sous 1024 px, champ collant dès 1024 px : `AddItemControl`) : branche l'ajout sur la Server Action `addShoppingItem`. Erreurs
// `list_full` et `label_too_long` traduites ; tout autre échec : « Pas enregistré ». Pas de `catch {}` nu :
// `settleAction`. Le champ lui-même n'importe aucune action (la page invitée le partage).
import { useTranslations } from "next-intl";

import { addShoppingItem } from "@/app/(app)/lists/shopping/actions";
import { settleAction } from "@/lib/settle-action";

import { AddItemControl } from "./AddItemControl";
import { useTrackWrite } from "./ShoppingSyncProvider";

export function ShoppingQuickAdd() {
  const t = useTranslations("shopping");
  const trackWrite = useTrackWrite();

  async function submit(label: string): Promise<string | null> {
    const outcome = await settleAction(() =>
      trackWrite(() => addShoppingItem(label)),
    );
    if (!outcome.ok) return t("list.notSaved");
    const result = outcome.value;
    if (result.ok) return null;
    if (result.code === "list_full") return t("quickAdd.listFull");
    if (result.code === "label_too_long") return t("quickAdd.labelTooLong");
    return t("list.notSaved");
  }

  return <AddItemControl onSubmit={submit} />;
}
