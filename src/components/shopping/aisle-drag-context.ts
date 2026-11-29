"use client";

// « Un rayon est en train d'être glissé » : posé par `ShoppingList` (état venu d'`AisleSortable`), lu par le bouton
// rond (`AddItemLauncher`), qui s'efface le temps du glisser pour ne pas recouvrir la poignée ni la cible du dépôt.
// Faux par défaut (page invitée : aucun glisser).
import { createContext, useContext } from "react";

export const AisleDragContext = createContext(false);

export function useAisleDragging(): boolean {
  return useContext(AisleDragContext);
}
