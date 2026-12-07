"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Pastille Catégorie de l'ajout rapide. Espace de la tâche fixé : ses catégories dans leur ordre. Sinon : toutes
// celles des espaces Pro, groupées par espace. Recherche par `matchName` / `rankMatches`. « Aucune » retire.
// « Créer la catégorie « … » dans <espace> » en bas quand aucun nom ne correspond exactement : par
// `saveCategory` de Réglages > Catégories ; sans espace fixé, une ligne par espace Pro (l'espace se choisit là).
import { FolderOpen } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { matchName, rankMatches } from "@/modules/core/name-key";

import type { ProSpace } from "./ClientChip";
import type { CreateOutcome } from "./load-quick-add-refs";
import type { CategoryOption } from "./quick-add-refs";
import {
  type RefCreate,
  RefChip,
  type RefRow,
  type RefSection,
} from "./RefChip";

type CategoryChipProps = {
  value: CategoryOption | null;
  onChange: (category: CategoryOption | null) => void;
  disabled: boolean;
  describedBy?: string;
  emptyLabel: "label" | "none";
  loadCategories: () => Promise<CategoryOption[] | null>;
  createCategory: (
    name: string,
    space: ProSpace,
  ) => Promise<CreateOutcome<CategoryOption>>;
  proSpaces: ProSpace[];
  /** Espace de la tâche, s'il est fixé. */
  spaceId: string | null;
};

export function CategoryChip({
  value,
  onChange,
  disabled,
  describedBy,
  emptyLabel,
  loadCategories,
  createCategory,
  proSpaces,
  spaceId,
}: CategoryChipProps) {
  const t = useTranslations("tasks.quickAdd.category");
  const tErrors = useTranslations("tasks.errors");
  const [data, setData] = useState<CategoryOption[]>([]);
  const [created, setCreated] = useState<CategoryOption[]>([]);

  const fixed = proSpaces.some((space) => space.id === spaceId)
    ? spaceId
    : null;
  const all = [
    ...data,
    ...created.filter((c) => !data.some((known) => known.id === c.id)),
  ];
  const scoped =
    fixed === null ? all : all.filter((c) => c.contextId === fixed);

  function row(category: CategoryOption, withSpace: boolean): RefRow {
    return {
      key: category.id,
      label: category.name,
      ...(withSpace && { detail: category.context }),
      selected: value?.id === category.id,
      onPick: () => onChange(category),
    };
  }

  function build(query: string): {
    sections: RefSection[];
    creates: RefCreate[];
  } {
    const typed = query.trim();
    let sections: RefSection[];
    if (typed !== "") {
      sections = [
        {
          key: "found",
          rows: rankMatches(typed, scoped, []).map((c) =>
            row(c, fixed === null),
          ),
        },
      ];
    } else if (fixed !== null) {
      sections = [{ key: "space", rows: scoped.map((c) => row(c, false)) }];
    } else {
      sections = proSpaces
        .map((space) => ({
          key: `space-${space.id}`,
          heading: space.name,
          rows: scoped
            .filter((c) => c.contextId === space.id)
            .map((c) => row(c, false)),
        }))
        .filter((section) => section.rows.length > 0);
    }
    const targets =
      fixed === null ? proSpaces : proSpaces.filter((s) => s.id === fixed);
    const exact = scoped.some((c) => matchName(typed, c.name) === "exact");
    const creates: RefCreate[] =
      typed === "" || exact
        ? []
        : targets.map((space) => ({
            key: `create-${space.id}`,
            label: t("create", { name: typed, space: space.name }),
            onCreate: async () => {
              const outcome = await createCategory(typed, space);
              if (!outcome.ok) {
                return outcome.code && tErrors.has(outcome.code)
                  ? tErrors(outcome.code)
                  : t("createFailed");
              }
              setCreated((list) => [...list, outcome.option]);
              onChange(outcome.option);
              return null;
            },
          }));
    return { sections, creates };
  }

  return (
    <RefChip
      icon={FolderOpen}
      hasValue={value !== null}
      disabled={disabled}
      describedBy={describedBy}
      texts={{
        triggerLabel: t("menuLabel", { current: value?.name ?? t("none") }),
        triggerText: value?.name ?? t(emptyLabel),
        search: t("search"),
        none: t("none"),
        loading: t("loading"),
        loadFailed: t("loadFailed"),
        noMatch: (query) => t("noMatch", { name: query }),
        manage: { label: t("manage"), href: "/settings/categories" },
      }}
      onClear={() => onChange(null)}
      load={async () => {
        const loaded = await loadCategories();
        if (loaded) setData(loaded);
        return loaded !== null;
      }}
      build={build}
    />
  );
}
