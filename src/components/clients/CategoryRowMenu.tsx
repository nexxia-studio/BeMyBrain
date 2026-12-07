"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 3 · DENSITY 6.
// Menu de la ligne d'une catégorie : bouton « … » de 44 px à droite de la ligne (hors du bouton qui ouvre la
// feuille de renommage), menu de Base UI opaque comme les autres (placement et styles de `chip-styles`).
// Active : Monter (désactivé sur la première), Descendre (désactivé sur la dernière active), Archiver.
// Placé sous le bouton « … » (retourné au-dessus en bas d'écran par la collision) : on voit sur quelle ligne on agit.
// Archivée : Désarchiver seulement. Boutons accessibles, pas de glisser (spec, décision Q7). Aucun appel serveur
// ici : l'appelant reçoit le choix.
import { Menu } from "@base-ui/react/menu";
import {
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Ellipsis,
  FolderArchive,
} from "lucide-react";
import { useTranslations } from "next-intl";

import {
  chipItemClass,
  chipPopupClass,
  chipPositionerClass,
  chipPositionerProps,
} from "../tasks/chip-styles";

export type RowCommand = "up" | "down" | "archive" | "unarchive";

type CategoryRowMenuProps = {
  name: string;
  archived: boolean;
  isFirst: boolean;
  isLast: boolean;
  onCommand: (command: RowCommand) => void;
};

const ICON = "size-4 shrink-0";
// Base UI marque un item désactivé par `data-disabled` (ce n'est pas un `:disabled`).
const MOVE_ITEM = `${chipItemClass} data-disabled:cursor-not-allowed data-disabled:opacity-50 data-disabled:hover:bg-transparent`;

export function CategoryRowMenu({
  name,
  archived,
  isFirst,
  isLast,
  onCommand,
}: CategoryRowMenuProps) {
  const t = useTranslations("taskCategories.menu");

  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={t("trigger", { name })}
        className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Ellipsis aria-hidden="true" className="size-5" strokeWidth={2} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner
          {...chipPositionerProps}
          side="bottom"
          sideOffset={4}
          align="end"
          className={chipPositionerClass}
        >
          <Menu.Popup className={chipPopupClass}>
            {archived ? (
              <Menu.Item
                className={chipItemClass}
                onClick={() => onCommand("unarchive")}
              >
                <ArchiveRestore
                  aria-hidden="true"
                  className={ICON}
                  strokeWidth={2}
                />
                {t("unarchive")}
              </Menu.Item>
            ) : (
              <>
                <Menu.Item
                  className={MOVE_ITEM}
                  disabled={isFirst}
                  onClick={() => onCommand("up")}
                >
                  <ArrowUp
                    aria-hidden="true"
                    className={ICON}
                    strokeWidth={2}
                  />
                  {t("moveUp")}
                </Menu.Item>
                <Menu.Item
                  className={MOVE_ITEM}
                  disabled={isLast}
                  onClick={() => onCommand("down")}
                >
                  <ArrowDown
                    aria-hidden="true"
                    className={ICON}
                    strokeWidth={2}
                  />
                  {t("moveDown")}
                </Menu.Item>
                <Menu.Item
                  className={chipItemClass}
                  onClick={() => onCommand("archive")}
                >
                  <FolderArchive
                    aria-hidden="true"
                    className={ICON}
                    strokeWidth={2}
                  />
                  {t("archive")}
                </Menu.Item>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
