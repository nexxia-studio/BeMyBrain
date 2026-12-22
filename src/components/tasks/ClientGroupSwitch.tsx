"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Interrupteur « Par client » de l'en-tête de la liste (côté Pro) : même pastille que les options du tableau
// (`BoardOptionSwitch`), même mémoire (cookie posé au geste puis par l'action, `saveBoardOption`). Préférence
// d'affichage (frontend.md « États ») : changement instantané de l'interrupteur, `aria-busy` pendant le rendu
// serveur qui regroupe la liste, échec → retour à la valeur enregistrée et message.
import { useTranslations } from "next-intl";

import { PreferenceStatus } from "@/components/shell/PreferenceStatus";
import { useOptimisticPreference } from "@/components/shell/use-optimistic-preference";
import { saveBoardOption } from "@/lib/save-board-option";

import { BoardOptionSwitch } from "./BoardOptionSwitch";

const save = (next: boolean) => saveBoardOption("groupByClient", next, !next);

type ClientGroupSwitchProps = {
  /** Cookie bmb_list_group_by_client, lu par le serveur. */
  checked: boolean;
};

export function ClientGroupSwitch({ checked }: ClientGroupSwitchProps) {
  const t = useTranslations("tasks.list");
  const { shown, pending, failed, update } = useOptimisticPreference(
    checked,
    save,
  );

  return (
    <div className="relative">
      <BoardOptionSwitch
        label={t("groupByClient")}
        checked={shown}
        busy={pending}
        onToggle={() => update(!shown)}
      />
      <PreferenceStatus failed={failed} className="left-0" />
    </div>
  );
}
