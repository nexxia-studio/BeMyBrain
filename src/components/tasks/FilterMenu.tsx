"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Corps commun des menus de filtre Client et Catégorie de l'en-tête de `/tasks` : même pastille de verre et
// même menu ancré (Base UI, opaque) que le filtre d'espace (`ContextFilterMenu`). Le choix s'écrit dans l'adresse
// par le routeur (`?client=<id>`), JAMAIS dans les cookies de côté et d'espace (deux mécanismes séparés) ; les
// autres paramètres de l'adresse sont gardés. Cibles de 44 px, changement instantané.
import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { cn } from "@/lib/utils";

import { listQueryWith, NONE_FILTER } from "./list-query";

// Valeur du choix « tous » dans le groupe radio (jamais un uuid, jamais « none »).
const ALL = "all";

export type FilterRow = {
  value: string;
  /** Nom saisi par l'utilisateur, jamais traduit. */
  label: string;
  /** Marque sous son parent. */
  indent?: boolean;
};

export type FilterSection = {
  key: string;
  /** Nom d'espace, affiché seulement s'il y a plusieurs sections. */
  heading?: string;
  rows: FilterRow[];
};

type FilterMenuProps = {
  /** Paramètre d'adresse (`client` ou `category`). */
  param: string;
  /** Nom du champ (« Client »), texte de la pastille sans filtre. */
  label: string;
  /** Libellé accessible de la pastille, avec la valeur courante. */
  triggerLabel: (current: string) => string;
  allLabel: string;
  noneLabel: string;
  /** Lien « Gérer … » en bas du menu, vers l'écran de Réglages. */
  manage: { label: string; href: string };
  sections: FilterSection[];
  /** Filtre effectif : un id, `"none"`, ou `null`. */
  selected: string | null;
};

const itemClass =
  "flex min-h-11 cursor-default items-center gap-2.5 rounded-md px-3 text-body font-semibold text-foreground outline-none select-none data-highlighted:bg-pill-track data-highlighted:ring-2 data-highlighted:ring-ring data-highlighted:ring-inset";

export function FilterMenu({
  param,
  label,
  triggerLabel,
  allLabel,
  noneLabel,
  manage,
  sections,
  selected,
}: FilterMenuProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const value = selected ?? ALL;
  const rows = sections.flatMap((section) => section.rows);
  const current =
    selected === null
      ? null
      : selected === NONE_FILTER
        ? noneLabel
        : (rows.find((row) => row.value === selected)?.label ?? null);
  const showHeadings = sections.length > 1;

  function choose(next: unknown) {
    if (next === value) return;
    const query = listQueryWith(
      Object.fromEntries(searchParams.entries()),
      param,
      next === ALL ? null : String(next),
    );
    router.replace(`${pathname}${query}`);
  }

  const item = (
    key: string,
    itemValue: string,
    text: string,
    indent = false,
  ) => (
    <Menu.RadioItem
      key={key}
      value={itemValue}
      closeOnClick
      className={cn(itemClass, indent && "pl-8 font-normal")}
    >
      <span className="flex size-4 shrink-0 items-center">
        <Menu.RadioItemIndicator>
          <Check
            aria-hidden="true"
            className="size-4 text-link"
            strokeWidth={2}
          />
        </Menu.RadioItemIndicator>
      </span>
      {text}
    </Menu.RadioItem>
  );

  return (
    <Menu.Root>
      <Menu.Trigger
        render={
          <motion.button
            whileTap={{ scale: 0.97 }}
            transition={{ duration: 0.1, ease: "easeOut" }}
          />
        }
        aria-label={triggerLabel(current ?? allLabel)}
        className="glass flex min-h-11 max-w-full items-center gap-1.5 rounded-full pr-3 pl-4 text-small font-semibold text-foreground"
      >
        <span className="truncate">{current ?? label}</span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0"
          strokeWidth={2}
        />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner
          sideOffset={8}
          align="start"
          className="z-(--z-overlay) outline-none"
        >
          <Menu.Popup className="max-h-(--available-height) min-w-48 overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-glass outline-none transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0">
            <Menu.RadioGroup value={value} onValueChange={choose}>
              {item(ALL, ALL, allLabel)}
              {sections.map((section) => (
                <Menu.Group key={section.key}>
                  {showHeadings && section.heading ? (
                    <Menu.GroupLabel className="px-3 pt-2 pb-1 text-caption font-semibold text-foreground uppercase">
                      {section.heading}
                    </Menu.GroupLabel>
                  ) : null}
                  {section.rows.map((row) =>
                    item(row.value, row.value, row.label, row.indent),
                  )}
                </Menu.Group>
              ))}
              {item(NONE_FILTER, NONE_FILTER, noneLabel)}
            </Menu.RadioGroup>
            <Menu.LinkItem
              render={<Link href={manage.href} />}
              className={cn(itemClass, "text-small text-link")}
            >
              {manage.label}
            </Menu.LinkItem>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
