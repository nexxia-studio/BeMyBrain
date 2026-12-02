import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import type { TaskCategoryRef, TaskClient } from "@/modules/tasks/queries";

// Légende Client et Catégorie d'une tâche (spec todo-pro, « Ligne et carte », Q10) : même rendu dans la ligne, la
// carte et les tuiles. Marque seule à l'écran (« Gemology », jamais « Parent › Marque »), nom complet (parent compris)
// et nature de l'information pour les lecteurs d'écran. Une seule ligne, ellipse au-delà de la largeur ; un client ou
// une catégorie archivés s'affichent tels quels. Contenu saisi : jamais traduit.

/** Nom complet d'un client : « Parent › Marque », ou le nom seul. Libellé accessible, jamais affiché. */
export function clientFullName(client: TaskClient) {
  return client.parentName === null
    ? client.name
    : `${client.parentName} › ${client.name}`;
}

type RefLegendProps = {
  /** Teinte de la marque : l'encre par défaut ; sur la tuile pleine, le blanc plein hérité de la ligne. */
  className?: string;
};

export function ClientLegend({
  client,
  className = "text-foreground",
}: RefLegendProps & { client: TaskClient }) {
  const t = useTranslations("tasks.list");
  return (
    <span className={cn("min-w-0 truncate", className)}>
      <span aria-hidden="true">{client.name}</span>
      <span className="sr-only">
        {t("client")} {clientFullName(client)}
      </span>
    </span>
  );
}

export function CategoryLegend({
  category,
  className,
}: RefLegendProps & { category: TaskCategoryRef }) {
  const t = useTranslations("tasks.list");
  return (
    <span className={cn("min-w-0 truncate", className)}>
      <span aria-hidden="true">{category.name}</span>
      <span className="sr-only">
        {t("category")} {category.name}
      </span>
    </span>
  );
}
