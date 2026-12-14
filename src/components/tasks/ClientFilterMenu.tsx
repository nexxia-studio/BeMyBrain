"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Menu Client de l'en-tête de `/tasks` (côté Pro seulement ; côté Privé la page ne le rend pas) : « Tous », les
// clients non archivés groupés par espace avec leurs marques en retrait (comme le sélecteur de l'ajout rapide),
// puis « Sans client ». Choisir un parent montre ses tâches et celles de ses marques, une marque seulement elle
// (règle de la lecture, `refConditions`).
import { useTranslations } from "next-intl";

import type { FilterClient } from "@/modules/tasks/filter-load";

import { FilterMenu } from "./FilterMenu";
import { sectionsBySpace } from "./filter-sections";

type ClientFilterMenuProps = {
  /** Clients actifs proposés : déjà limités à l'espace filtré par la page. */
  clients: FilterClient[];
  selected: string | null;
};

export function ClientFilterMenu({ clients, selected }: ClientFilterMenuProps) {
  const t = useTranslations("tasks.filters.client");
  return (
    <FilterMenu
      param="client"
      label={t("label")}
      triggerLabel={(current) => t("menuLabel", { current })}
      allLabel={t("all")}
      noneLabel={t("none")}
      manage={{ label: t("manage"), href: "/settings/clients" }}
      sections={sectionsBySpace(clients, {
        indent: (client) => client.parentId !== null,
      })}
      selected={selected}
    />
  );
}
