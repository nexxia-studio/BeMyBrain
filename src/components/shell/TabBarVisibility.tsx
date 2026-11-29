"use client";

// Contexte « la barre d'onglets est cachée » : lu par la barre et, plus tard, par le bouton rond des Courses.
import { createContext, useContext } from "react";

import { useTabBarVisibility } from "./use-tab-bar-visibility";

export const TabBarHiddenContext = createContext(false);

export function useTabBarHidden(): boolean {
  return useContext(TabBarHiddenContext);
}

export function TabBarVisibilityProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const hidden = useTabBarVisibility();
  return <TabBarHiddenContext value={hidden}>{children}</TabBarHiddenContext>;
}
