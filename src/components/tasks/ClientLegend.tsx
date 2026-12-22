import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import type { TaskClient } from "@/modules/tasks/queries";

import type { RefLegendProps } from "./ref-legend-props";

// Légende Client d'une tâche (spec todo-pro, « Ligne et carte », Q10) : même rendu dans la ligne, la carte et les
// tuiles (la catégorie a sa légende, `CategoryLegend`). Marque seule à l'écran (« Gemology », jamais « Parent › Marque »), nom complet (parent compris)
// et nature de l'information pour les lecteurs d'écran. Une seule ligne, ellipse au-delà de la largeur ; un client
// archivé s'affiche tel quel. Contenu saisi : jamais traduit.
// `relative` : le texte `sr-only` (absolu) reste sous le rognage ; sans lui, un nom long élargit la page.

/** Nom complet d'un client : « Parent › Marque », ou le nom seul. Libellé accessible, jamais affiché. */
export function clientFullName(client: TaskClient) {
  return client.parentName === null
    ? client.name
    : `${client.parentName} › ${client.name}`;
}

export function ClientLegend({
  client,
  className = "text-foreground",
}: RefLegendProps & { client: TaskClient }) {
  const t = useTranslations("tasks.list");
  return (
    <span className={cn("relative min-w-0 truncate", className)}>
      <span aria-hidden="true">{client.name}</span>
      <span className="sr-only">
        {t("client")} {clientFullName(client)}
      </span>
    </span>
  );
}
