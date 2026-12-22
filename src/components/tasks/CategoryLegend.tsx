import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import type { TaskCategoryRef } from "@/modules/tasks/queries";

import type { RefLegendProps } from "./ref-legend-props";

// Légende Catégorie d'une tâche (spec todo-pro, « Ligne et carte », Q10) : même rendu dans la ligne, la carte et les
// tuiles. Le nom de la catégorie à l'écran, sa nature (« Catégorie ») pour les lecteurs d'écran. Une seule ligne,
// ellipse au-delà de la largeur ; une catégorie archivée s'affiche telle quelle. Contenu saisi : jamais traduit.
// `relative` : voir `ClientLegend`.

export function CategoryLegend({
  category,
  className,
}: RefLegendProps & { category: TaskCategoryRef }) {
  const t = useTranslations("tasks.list");
  return (
    <span className={cn("relative min-w-0 truncate", className)}>
      <span aria-hidden="true">{category.name}</span>
      <span className="sr-only">
        {t("category")} {category.name}
      </span>
    </span>
  );
}
