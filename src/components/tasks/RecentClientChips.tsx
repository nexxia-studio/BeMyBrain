"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Puces des 5 derniers clients sous le titre de l'ajout rapide : une rangée défilante à toutes les largeurs.
// Un tap pose le client, un second le retire ; le champ titre garde le focus (clavier iOS). Rien sans client.
import { Check } from "lucide-react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

import { chipTriggerClass } from "./chip-styles";
import { loadQuickAddClients } from "./load-quick-add-refs";
import type { ClientOption } from "./quick-add-refs";

type RecentClientChipsProps = {
  selectedId: string | null;
  onChange: (client: ClientOption | null) => void;
  disabled: boolean;
  /** Saisie `@` / `#` en cours : la rangée s'efface, sans relire les récents à son retour. */
  hidden: boolean;
  /** Change après une création de tâche : les récents sont relus, la rangée reste affichée entre-temps. */
  round: number;
};

export function RecentClientChips({
  selectedId,
  onChange,
  disabled,
  hidden,
  round,
}: RecentClientChipsProps) {
  const t = useTranslations("tasks.quickAdd.client");
  const [recent, setRecent] = useState<ClientOption[]>([]);

  useEffect(() => {
    // Échec de lecture : pas de rangée, la pastille Client dit l'erreur.
    void loadQuickAddClients().then((loaded) => {
      if (!loaded) return;
      setRecent(
        loaded.recentIds.flatMap(
          (id) => loaded.clients.find((client) => client.id === id) ?? [],
        ),
      );
    });
  }, [round]);

  if (hidden || recent.length === 0) return null;
  return (
    <motion.div
      role="group"
      aria-label={t("recent")}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15, ease: "easeOut" }}
      // Marge interne : le défilement ne rogne pas l'anneau de focus des puces.
      className="-m-1 flex gap-2 overflow-x-auto p-1"
    >
      {recent.map((client) => {
        const selected = client.id === selectedId;
        return (
          <button
            key={client.id}
            type="button"
            aria-pressed={selected}
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onChange(selected ? null : client)}
            className={cn(
              chipTriggerClass,
              "max-w-56 shrink-0 text-foreground",
              selected && "border-ring",
            )}
          >
            {selected && (
              <Check
                aria-hidden="true"
                className="size-4 shrink-0"
                strokeWidth={2}
              />
            )}
            <span className="truncate">{client.name}</span>
          </button>
        );
      })}
    </motion.div>
  );
}
