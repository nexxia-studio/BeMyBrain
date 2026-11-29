"use client";

// Synchro instantanée de la liste (ADR-011, spec listes « Temps réel » et « Rattrapage »).
// Le message temps réel n'est qu'un SIGNAL `{ rev }` : aucun état n'est reconstruit à partir des messages. Un `rev`
// plus récent que celui de l'écran déclenche la relecture (`refresh`, fournie par l'appelant : propriétaire ou
// invité) ; un `rev` ancien ou égal est ignoré. Rattrapage obligatoire, sans condition de `rev` : reconnexion du
// canal, retour au premier plan (`visibilitychange`), retour du réseau (`online`).
// Le SDK Ably est chargé à la demande (`loadSdk`, jamais d'import statique : hors bundle initial, verrou dans
// tests/build/initial-bundle.test.ts), seulement une fois le jeton obtenu : sans clé, il n'est jamais téléchargé.
// Mode dégradé (jeton refusé ou indisponible, SDK introuvable, canal en échec) : silencieux, sans erreur ni journal ;
// la relecture se fait par `visibilitychange`, `online` et un intervalle long tant que le canal n'est pas rétabli.
// Aucun jeton (Ably ou lien) n'est écrit dans un journal.
// raccourci: une fois dégradé, la connexion n'est retentée que par la reconnexion automatique du SDK — ajouter une
// nouvelle demande de jeton au retour au premier plan si les pannes d'autorisation se révèlent fréquentes.
import { useCallback, useEffect, useRef } from "react";

import type { RealtimeTokenResult } from "@/modules/shopping/realtime-token-result";
import type { SubscribeTokenRequest } from "@/modules/shopping/realtime";

/** Renouvellement du jeton : le jeton dure 10 minutes (TOKEN_TTL_MS côté serveur), on le change avant. */
export const RENEW_BEFORE_EXPIRY_MS = 8 * 60 * 1000;
/** Relecture périodique tant que le canal n'est pas rétabli (page visible seulement). */
export const DEGRADED_POLL_MS = 45_000;

export type SyncConnection = {
  /** Obtient un nouveau jeton auprès d'Ably (appelle `authCallback`). Rejette si le jeton est refusé. */
  renew: () => Promise<unknown> | void;
  close: () => void;
};

/** Ce que le hook demande au SDK : un abonnement en lecture seule à un canal, rien d'autre. */
export type SyncConnect = (options: {
  channel: string;
  authCallback: (
    callback: (
      error: string | null,
      request: SubscribeTokenRequest | null,
    ) => void,
  ) => void;
  /** Donnée brute d'un message : lue défensivement (seul `rev` compte). */
  onSignal: (data: unknown) => void;
  /** Canal (re)joint. */
  onLive: () => void;
  /** Canal ou connexion perdus ou refusés. */
  onDegraded: () => void;
}) => SyncConnection;

export type SyncOptions = {
  /** `rev` de la liste affichée (rendu serveur). */
  rev: number;
  getToken: () => Promise<RealtimeTokenResult>;
  refresh: () => void | Promise<unknown>;
  /** Chargeur du SDK, injectable en test ; par défaut l'import différé du build modulaire d'Ably. */
  loadSdk?: () => Promise<SyncConnect>;
};

const loadAbly = async (): Promise<SyncConnect> =>
  (await import("./ably-connection")).connect;

/** `rev` renvoyé par une action d'écriture (`{ ok: true, result: { rev } }`), lu défensivement ; null sinon. */
function revOfOutcome(outcome: unknown): number | null {
  const result = (outcome as { result?: { rev?: unknown } } | null)?.result;
  const rev = result?.rev;
  return typeof rev === "number" && Number.isSafeInteger(rev) ? rev : null;
}

/** Suit les écritures du porteur de l'écran : voir `trackWrite`. */
export type TrackWrite = <T>(call: () => Promise<T>) => Promise<T>;

export function useShoppingSync({
  rev,
  getToken,
  refresh,
  loadSdk = loadAbly,
}: SyncOptions): { trackWrite: TrackWrite } {
  // Plus grand `rev` affiché ou déjà demandé : un signal égal ou plus ancien ne relit pas.
  const seenRev = useRef(rev);
  const latest = useRef({ getToken, refresh, loadSdk });
  useEffect(() => {
    latest.current = { getToken, refresh, loadSdk };
  });
  // Écritures du porteur de l'écran en vol, et plus grand `rev` signalé pendant ce temps. Le signal d'une
  // écriture est publié après son commit, avec le `rev` LU à ce moment : l'ajout suivant peut déjà l'avoir
  // dépassé. Sans ce suivi, l'écho de nos propres écritures provoquait une relecture entre deux ajouts enchaînés.
  const writes = useRef({ inFlight: 0, pending: 0 });
  const trackWrite = useCallback<TrackWrite>(async (call) => {
    writes.current.inFlight += 1;
    try {
      const value = await call();
      const own = revOfOutcome(value);
      // `rev` renvoyé par le serveur : l'écran affiche au moins celui-là (l'écho égal ou plus ancien est ignoré).
      if (own !== null) seenRev.current = Math.max(seenRev.current, own);
      return value;
    } finally {
      writes.current.inFlight -= 1;
      const { inFlight, pending } = writes.current;
      if (inFlight === 0) {
        writes.current.pending = 0;
        // Un signal plus récent que nos écritures vient d'un autre appareil : relecture.
        if (pending > seenRev.current) {
          seenRev.current = pending;
          try {
            void Promise.resolve(latest.current.refresh()).catch(() => {});
          } catch {
            // La relecture suivante rattrape.
          }
        }
      }
    }
  }, []);
  useEffect(() => {
    // Jamais en arrière : un rendu portant un rev plus ancien que celui déjà demandé ne rouvre pas la relecture.
    seenRev.current = Math.max(seenRev.current, rev);
  }, [rev]);

  useEffect(() => {
    let cancelled = false;
    let connection: SyncConnection | null = null;
    let renewTimer: ReturnType<typeof setInterval> | undefined;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let everLive = false;

    const reload = () => {
      try {
        void Promise.resolve(latest.current.refresh()).catch(() => {});
      } catch {
        // La relecture suivante rattrape.
      }
    };
    const degrade = () => {
      if (cancelled || pollTimer) return;
      pollTimer = setInterval(() => {
        if (document.visibilityState === "visible") reload();
      }, DEGRADED_POLL_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") reload();
    };
    const onOnline = () => reload();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);

    (async () => {
      try {
        const token = await latest.current.getToken();
        if (cancelled) return;
        if (!token.ok) return degrade();
        const connect = await latest.current.loadSdk();
        if (cancelled) return;
        let first: RealtimeTokenResult | null = token;
        connection = connect({
          channel: token.channel,
          authCallback: (callback) => {
            void (async () => {
              try {
                const result = first ?? (await latest.current.getToken());
                first = null;
                if (result.ok) callback(null, result.tokenRequest);
                else callback("token-refused", null);
              } catch {
                callback("token-unavailable", null);
              }
            })();
          },
          onSignal: (data) => {
            if (cancelled || typeof data !== "object" || data === null) return;
            const next = (data as { rev?: unknown }).rev;
            if (typeof next !== "number" || !Number.isSafeInteger(next)) return;
            if (next <= seenRev.current) return;
            if (writes.current.inFlight > 0) {
              writes.current.pending = Math.max(writes.current.pending, next);
              return;
            }
            seenRev.current = next;
            reload();
          },
          onLive: () => {
            if (cancelled) return;
            const recovered = everLive || pollTimer !== undefined;
            everLive = true;
            clearInterval(pollTimer);
            pollTimer = undefined;
            if (recovered) reload();
          },
          onDegraded: degrade,
        });
        renewTimer = setInterval(() => {
          void (async () => {
            try {
              await connection?.renew();
            } catch {
              degrade();
            }
          })();
        }, RENEW_BEFORE_EXPIRY_MS);
      } catch {
        degrade();
      }
    })();

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      clearInterval(renewTimer);
      clearInterval(pollTimer);
      try {
        connection?.close();
      } catch {
        // Fermeture déjà faite.
      }
    };
  }, []);
  return { trackWrite };
}
