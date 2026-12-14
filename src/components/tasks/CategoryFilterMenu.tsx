"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Menu Catégorie de l'en-tête de `/tasks` (côté Pro seulement) : « Toutes », les catégories de l'espace filtré
// (de tous les espaces Pro, groupées par espace, sans filtre d'espace), puis « Sans catégorie ».
import { useTranslations } from "next-intl";

import type { FilterCategory } from "@/modules/tasks/filter-load";

import { FilterMenu } from "./FilterMenu";
import { sectionsBySpace } from "./filter-sections";

type CategoryFilterMenuProps = {
  /** Catégories actives proposées : déjà limitées à l'espace filtré par la page. */
  categories: FilterCategory[];
  selected: string | null;
};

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
      manage={{ label: t("manage"), href: "/settings/categories" }}
      sections={sectionsBySpace(categories)}
      selected={selected}
    />
  );
}
