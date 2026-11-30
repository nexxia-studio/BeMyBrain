"use client";

// Ajout d'article des Courses (BRAIN-83) : bouton rond sous 1024 px (`AddItemLauncher`), champ collant inchangé dès
// 1024 px (`QuickAddField`). Partagé par le propriétaire et l'invité : n'importe rien de `src/app/(app)` (verrou du
// bundle de /l/<jeton>). Au rendu serveur : variante mobile (`useMediaQuery`, ADR-008).
import { useMediaQuery } from "@/lib/use-media-query";

import { AddItemLauncher } from "./AddItemLauncher";
import { QuickAddField } from "./QuickAddField";

type AddItemControlProps = {
  onSubmit: (label: string) => Promise<string | null>;
  /** Vrai côté propriétaire (barre d'onglets sous 1024 px), faux sur la page invitée. */
  reserveTabBar?: boolean;
};

export function AddItemControl({
  onSubmit,
  reserveTabBar = true,
}: AddItemControlProps) {
  const desktop = useMediaQuery("(min-width: 1024px)");
  return desktop ? (
    <QuickAddField onSubmit={onSubmit} reserveTabBar={reserveTabBar} />
  ) : (
    <AddItemLauncher onSubmit={onSubmit} reserveTabBar={reserveTabBar} />
  );
}
