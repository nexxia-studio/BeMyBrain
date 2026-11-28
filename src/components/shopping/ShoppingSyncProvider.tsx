"use client";

import { useRouter } from "next/navigation";

import type { RealtimeTokenResult } from "@/modules/shopping/realtime-token-result";

import { useShoppingSync } from "./useShoppingSync";

type ShoppingSyncProviderProps = {
  /** `rev` de la liste rendue par le serveur. */
  rev: number;
  /** Server Action de jeton d'abonnement (propriétaire ici ; l'invité passera la sienne, tâche 34). */
  getToken: () => Promise<RealtimeTokenResult>;
  /** Relecture ; par défaut, nouveau rendu serveur de la page (`router.refresh()`). */
  refresh?: () => void | Promise<unknown>;
  children: React.ReactNode;
};

/** Branche la synchro instantanée sur un écran de liste ; ne rend rien d'autre que ses enfants. */
export function ShoppingSyncProvider({
  rev,
  getToken,
  refresh,
  children,
}: ShoppingSyncProviderProps) {
  const router = useRouter();
  useShoppingSync({
    rev,
    getToken,
    refresh: refresh ?? (() => router.refresh()),
  });
  return children;
}
