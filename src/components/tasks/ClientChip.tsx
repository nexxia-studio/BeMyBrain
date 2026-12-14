"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Pastille Client de l'ajout rapide. Recherche par `matchName` / `rankMatches` (casse, accents, début de mot,
// forme compacte), récents en tête, puis les clients groupés par espace, marques sous leur parent. « Aucun »
// retire. « Créer le client « … » » en bas quand aucun nom ne correspond exactement : par `createClient` de
// Réglages > Clients, dans l'espace de la tâche s'il est Pro, sinon Nexxia ou le premier espace Pro.
// raccourci: pas d'étape « espace et parent » avant de créer (la spec en prévoit une) — à ajouter avec la syntaxe @ (PR B).
import { Building2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { matchName, nameKey, rankMatches } from "@/modules/core/name-key";

import type { CreateOutcome, QuickAddClients } from "./load-quick-add-refs";
import type { ClientOption } from "./quick-add-refs";
import {
  type RefCreate,
  RefChip,
  type RefRow,
  type RefSection,
} from "./RefChip";

export type ProSpace = { id: string; name: string };

type ClientChipProps = {
  value: ClientOption | null;
  onChange: (client: ClientOption | null) => void;
  disabled: boolean;
  describedBy?: string;
  /** `label` nomme le champ (ajout rapide) ; `none` dit l'absence (détail). */
  emptyLabel: "label" | "none";
  loadClients: () => Promise<QuickAddClients | null>;
  createClient: (
    name: string,
    space: ProSpace,
  ) => Promise<CreateOutcome<ClientOption>>;
  proSpaces: ProSpace[];
  /** Espace de la tâche, s'il est fixé. */
  spaceId: string | null;
};

/** Espace où se crée un client : celui de la tâche s'il est Pro, sinon Nexxia, sinon le premier. */
function creationSpace(spaces: ProSpace[], spaceId: string | null) {
  return (
    spaces.find((space) => space.id === spaceId) ??
    spaces.find((space) => nameKey(space.name) === "nexxia") ??
    spaces[0]
  );
}

export function ClientChip({
  value,
  onChange,
  disabled,
  describedBy,
  emptyLabel,
  loadClients,
  createClient,
  proSpaces,
  spaceId,
}: ClientChipProps) {
  const t = useTranslations("tasks.quickAdd.client");
  const tErrors = useTranslations("clients.errors");
  const [data, setData] = useState<QuickAddClients | null>(null);
  // Clients créés dans cet ajout rapide, avant que la lecture ne les ramène.
  const [created, setCreated] = useState<ClientOption[]>([]);

  const clients = [
    ...(data?.clients ?? []),
    ...created.filter(
      (c) => !(data?.clients ?? []).some((known) => known.id === c.id),
    ),
  ];
  const recentIds = [...created.map((c) => c.id), ...(data?.recentIds ?? [])];

  function row(client: ClientOption, key: string, indent = false): RefRow {
    return {
      key,
      label: client.name,
      ...(client.parentName !== null &&
        !indent && { detail: client.parentName }),
      indent,
      selected: value?.id === client.id,
      onPick: () => onChange(client),
    };
  }

  function build(query: string): {
    sections: RefSection[];
    creates: RefCreate[];
  } {
    const typed = query.trim();
    let sections: RefSection[];
    if (typed === "") {
      const recents = recentIds
        .slice(0, 5)
        .map((id) => clients.find((c) => c.id === id))
        .filter((c): c is ClientOption => c !== undefined);
      const spaces = [...new Set(clients.map((c) => c.context))].sort((a, b) =>
        a.localeCompare(b, "fr"),
      );
      sections = [
        ...(recents.length > 0
          ? [
              {
                key: "recent",
                heading: t("recent"),
                rows: recents.map((c) => row(c, `recent-${c.id}`)),
              },
            ]
          : []),
        ...spaces.map((space) => ({
          key: `space-${space}`,
          heading: space,
          rows: clients
            .filter((c) => c.context === space)
            .map((c) => row(c, c.id, c.parentId !== null)),
        })),
      ];
    } else {
      const found = rankMatches(typed, clients, recentIds);
      sections = [{ key: "found", rows: found.map((c) => row(c, c.id)) }];
    }
    const space = creationSpace(proSpaces, spaceId);
    const exact = clients.some((c) => matchName(typed, c.name) === "exact");
    const creates: RefCreate[] =
      typed !== "" && !exact && space
        ? [
            {
              key: "create",
              label: t("create", { name: typed, space: space.name }),
              onCreate: async () => {
                const outcome = await createClient(typed, space);
                if (!outcome.ok) {
                  return outcome.code && tErrors.has(outcome.code)
                    ? tErrors(outcome.code)
                    : t("createFailed");
                }
                setCreated((list) => [...list, outcome.option]);
                onChange(outcome.option);
                return null;
              },
            },
          ]
        : [];
    return { sections, creates };
  }

  return (
    <RefChip
      icon={Building2}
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
        manage: { label: t("manage"), href: "/settings/clients" },
      }}
      onClear={() => onChange(null)}
      load={async () => {
        const loaded = await loadClients();
        if (loaded) setData(loaded);
        return loaded !== null;
      }}
      build={build}
    />
  );
}
