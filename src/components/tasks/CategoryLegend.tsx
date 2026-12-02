import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import type { TaskCategoryRef } from "@/modules/tasks/queries";

import type { RefLegendProps } from "./ClientLegend";

// Légende Client et Catégorie d'une tâche (spec todo-pro, « Ligne et carte », Q10) : même rendu dans la ligne, la
// carte et les tuiles. Marque seule à l'écran (« Gemology », jamais « Parent › Marque »), nom complet (parent compris)
// et nature de l'information pour les lecteurs d'écran. Une seule ligne, ellipse au-delà de la largeur ; un client ou
// une catégorie archivés s'affichent tels quels. Contenu saisi : jamais traduit.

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
