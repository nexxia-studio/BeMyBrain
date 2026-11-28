// Seul fichier de `src/` qui importe le SDK Ably, et seulement par `import("./ably-connection")` depuis
// useShoppingSync (chargement à la demande, verrou : tests/build/initial-bundle.test.ts). Build MODULAIRE : le
// transport WebSocket et `fetch` seulement (sans MsgPack, présence, chiffrement, historique) ; abonnement en lecture,
// aucune publication (le jeton n'a que `subscribe`). La demande de jeton signée vient du serveur (`authCallback`).
import { BaseRealtime, FetchRequest, WebSocketTransport } from "ably/modular";

import type { SyncConnect } from "./useShoppingSync";

export const connect: SyncConnect = ({
  channel,
  authCallback,
  onSignal,
  onLive,
  onDegraded,
}) => {
  const client = new BaseRealtime({
    authCallback: (_params, callback) => authCallback(callback),
    plugins: { WebSocketTransport, FetchRequest },
  });
  client.connection.on((change) => {
    if (change.current === "connected") onLive();
    else if (
      change.current === "disconnected" ||
      change.current === "suspended" ||
      change.current === "failed"
    )
      onDegraded();
  });
  const realtimeChannel = client.channels.get(channel);
  realtimeChannel.on((change) => {
    if (change.current === "failed" || change.current === "suspended")
      onDegraded();
    // Canal rejoint après une coupure : des messages ont pu être manqués, relecture.
    else if (
      change.current === "attached" &&
      (change.previous === "suspended" || change.previous === "detached")
    )
      onLive();
  });
  realtimeChannel
    .subscribe((message) => onSignal(message.data))
    .catch(onDegraded);
  return {
    renew: () => client.auth.authorize(),
    close: () => client.close(),
  };
};
