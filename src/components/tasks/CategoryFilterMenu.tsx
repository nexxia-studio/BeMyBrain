"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Menu Catégorie de l'en-tête de `/tasks` (côté Pro seulement) : « Toutes », les catégories de l'espace filtré
// (de tous les espaces Pro, groupées par espace, sans filtre d'espace), puis « Sans catégorie ».
import { useTranslations } from "next-intl";

import type { FilterCategory } from "@/modules/tasks/filter-load";

import { FilterMenu, type FilterSection } from "./FilterMenu";

type CategoryFilterMenuProps = {
  /** Catégories actives proposées : déjà limitées à l'espace filtré par la page. */
  categories: FilterCategory[];
  selected: string | null;
};

function categorySections(categories: FilterCategory[]): FilterSection[] {
  const spaces = [...new Set(categories.map((c) => c.contextId))];
  return spaces.map((contextId) => {
    const inSpace = categories.filter((c) => c.contextId === contextId);
    return {
      key: contextId,
      heading: inSpace[0]?.context,
      rows: inSpace.map((c) => ({ value: c.id, label: c.name })),
    };
  });
}

export function CategoryFilterMenu({
  categories,
  selected,
}: CategoryFilterMenuProps) {
  const t = useTranslations("tasks.filters.category");
  return (
    <FilterMenu
      param="category"
      label={t("label")}
      triggerLabel={(current) => t("menuLabel", { current })}
      allLabel={t("all")}
      noneLabel={t("none")}
      sections={categorySections(categories)}
      selected={selected}
    />
  );
}
