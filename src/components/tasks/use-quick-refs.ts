"use client";

// Listes lues pour la syntaxe `@` / `#` (ajout rapide, et palette à la tâche 26) : chargées quand un premier
// jeton apparaît, relues à l'apparition suivante (un client créé entre-temps par une pastille y figure).
import { useEffect, useState } from "react";

import {
  loadQuickAddCategories,
  loadQuickAddClients,
} from "./load-quick-add-refs";
import type { CategoryOption, ClientOption } from "./quick-add-refs";

export type RefsStatus = "loading" | "ready" | "failed";

export function useQuickRefs(wantClients: boolean, wantCategories: boolean) {
  const [clients, setClients] = useState<{
    status: RefsStatus;
    list: ClientOption[];
    recentIds: string[];
  }>({ status: "loading", list: [], recentIds: [] });
  const [categories, setCategories] = useState<{
    status: RefsStatus;
    list: CategoryOption[];
  }>({ status: "loading", list: [] });

  useEffect(() => {
    if (!wantClients) return;
    void loadQuickAddClients().then((loaded) =>
      setClients((known) =>
        loaded
          ? {
              status: "ready",
              list: loaded.clients,
              recentIds: loaded.recentIds,
            }
          : { ...known, status: "failed" },
      ),
    );
  }, [wantClients]);

  useEffect(() => {
    if (!wantCategories) return;
    void loadQuickAddCategories().then((list) =>
      setCategories((known) =>
        list ? { status: "ready", list } : { ...known, status: "failed" },
      ),
    );
  }, [wantCategories]);

  return { clients, categories };
}
