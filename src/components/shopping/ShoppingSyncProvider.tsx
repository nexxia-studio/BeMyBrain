"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext } from "react";

import type { RealtimeTokenResult } from "@/modules/shopping/realtime-token-result";

import { useShoppingSync, type TrackWrite } from "./useShoppingSync";

// Sans fournisseur (composants testés seuls, page invitée) : l'appel passe tel quel.
const passThrough: TrackWrite = (call) => call();
const TrackWriteContext = createContext<TrackWrite>(passThrough);

/** À envelopper autour de chaque écriture du porteur de l'écran : son écho {rev} ne déclenche pas de relecture. */
export function useTrackWrite(): TrackWrite {
  return useContext(TrackWriteContext);
}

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
  const { trackWrite } = useShoppingSync({
    rev,
    getToken,
    refresh: refresh ?? (() => router.refresh()),
  });
  return <TrackWriteContext value={trackWrite}>{children}</TrackWriteContext>;
}
