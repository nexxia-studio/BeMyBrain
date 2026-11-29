import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { StrictMode, useOptimistic, useTransition } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";

import type { RealtimeTokenResult } from "@/modules/shopping/realtime-token-result";

import {
  DEGRADED_POLL_MS,
  RENEW_BEFORE_EXPIRY_MS,
  useShoppingSync,
  type SyncConnect,
  type SyncOptions,
} from "./useShoppingSync";

// SDK factice injecté : aucune clé, aucun réseau. Le test pilote les événements du « canal ».
const REQUEST = {
  keyName: "k",
  ttl: 600000,
  capability: "{}",
  timestamp: 1,
  nonce: "n",
  clientId: "owner-0123456789abcdef",
  mac: "m",
};
const OK: RealtimeTokenResult = {
  ok: true,
  channel: "shopping:test:abc",
  tokenRequest: REQUEST,
};

type Connection = {
  options: Parameters<SyncConnect>[0];
  renew: Mock<() => Promise<void> | void>;
  close: Mock<() => void>;
};

function setup() {
  const connections: Connection[] = [];
  const connect: SyncConnect = (options) => {
    const connection: Connection = {
      options,
      renew: vi.fn(async () => {}),
      close: vi.fn(),
    };
    connections.push(connection);
    return connection;
  };
  const getToken = vi.fn(async (): Promise<RealtimeTokenResult> => OK);
  const refresh = vi.fn();
  const loadSdk = vi.fn(async () => connect);
  const live = () => connections.filter((c) => c.close.mock.calls.length === 0);
  return { connections, getToken, refresh, loadSdk, live };
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

function hook(
  s: ReturnType<typeof setup>,
  rev = 5,
  extra: Partial<SyncOptions> = {},
) {
  return renderHook(
    (props: { rev: number }) =>
      useShoppingSync({
        rev: props.rev,
        getToken: s.getToken,
        refresh: s.refresh,
        loadSdk: s.loadSdk,
        ...extra,
      }),
    { initialProps: { rev } },
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useShoppingSync", () => {
  it("un rev plus récent déclenche la relecture", async () => {
    const s = setup();
    hook(s, 5);
    await flush();
    act(() => s.connections[0]!.options.onSignal({ rev: 6 }));
    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it("un rev ancien ou égal est ignoré, un message mal formé aussi", async () => {
    const s = setup();
    hook(s, 5);
    await flush();
    const { onSignal } = s.connections[0]!.options;
    act(() => {
      onSignal({ rev: 5 });
      onSignal({ rev: 2 });
      onSignal({ rev: "9" });
      onSignal(null);
      onSignal({});
    });
    expect(s.refresh).not.toHaveBeenCalled();
  });

  it("le même rev reçu deux fois ne relit qu'une fois, et un rev encore plus récent relit", async () => {
    const s = setup();
    hook(s, 5);
    await flush();
    const { onSignal } = s.connections[0]!.options;
    act(() => {
      onSignal({ rev: 6 });
      onSignal({ rev: 6 });
    });
    expect(s.refresh).toHaveBeenCalledTimes(1);
    act(() => onSignal({ rev: 7 }));
    expect(s.refresh).toHaveBeenCalledTimes(2);
  });

  it("après la relecture (rev affiché mis à jour), un rev égal est ignoré", async () => {
    const s = setup();
    const { rerender } = hook(s, 5);
    await flush();
    act(() => s.connections[0]!.options.onSignal({ rev: 6 }));
    rerender({ rev: 6 });
    act(() => s.connections[0]!.options.onSignal({ rev: 6 }));
    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it("un rev affiché plus ancien que celui déjà demandé ne le fait pas reculer", async () => {
    const s = setup();
    const { rerender } = hook(s, 5);
    await flush();
    act(() => s.connections[0]!.options.onSignal({ rev: 7 }));
    rerender({ rev: 6 });
    act(() => s.connections[0]!.options.onSignal({ rev: 7 }));
    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it("rev changé par la page : la connexion n'est pas recréée", async () => {
    const s = setup();
    const { rerender } = hook(s, 5);
    await flush();
    rerender({ rev: 6 });
    await flush();
    expect(s.connections).toHaveLength(1);
    expect(s.getToken).toHaveBeenCalledTimes(1);
  });

  it("relit à la reconnexion du canal, pas à la première connexion", async () => {
    const s = setup();
    hook(s, 5);
    await flush();
    const { onLive, onDegraded } = s.connections[0]!.options;
    act(() => onLive());
    expect(s.refresh).not.toHaveBeenCalled();
    act(() => onDegraded());
    act(() => onLive());
    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it("relit au retour au premier plan, pas quand la page se cache", async () => {
    const s = setup();
    hook(s, 5);
    await flush();
    const visibility = vi.spyOn(document, "visibilityState", "get");
    visibility.mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(s.refresh).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it("relit au retour du réseau", async () => {
    const s = setup();
    hook(s, 5);
    await flush();
    act(() => void window.dispatchEvent(new Event("online")));
    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it("le jeton est renouvelé avant son expiration (10 minutes), puis à chaque période", async () => {
    const s = setup();
    hook(s, 5);
    await flush();
    const conn = s.connections[0]!;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RENEW_BEFORE_EXPIRY_MS - 1);
    });
    expect(conn.renew).not.toHaveBeenCalled();
    expect(RENEW_BEFORE_EXPIRY_MS).toBeLessThan(10 * 60 * 1000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(conn.renew).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RENEW_BEFORE_EXPIRY_MS);
    });
    expect(conn.renew).toHaveBeenCalledTimes(2);
  });

  it("authCallback rend la demande de jeton (le premier jeton réutilisé, puis un nouveau à chaque appel)", async () => {
    const s = setup();
    hook(s, 5);
    await flush();
    const { authCallback } = s.connections[0]!.options;
    const first = vi.fn();
    authCallback(first);
    await flush();
    expect(first).toHaveBeenCalledWith(null, REQUEST);
    expect(s.getToken).toHaveBeenCalledTimes(1);
    const second = vi.fn();
    authCallback(second);
    await flush();
    expect(s.getToken).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledWith(null, REQUEST);
  });

  it("jeton refusé au renouvellement : l'authCallback échoue sans exception", async () => {
    const s = setup();
    hook(s, 5);
    await flush();
    const { authCallback } = s.connections[0]!.options;
    authCallback(vi.fn());
    await flush();
    s.getToken.mockResolvedValueOnce({ ok: false, code: "invalid-link" });
    const cb = vi.fn();
    authCallback(cb);
    await flush();
    expect(cb).toHaveBeenCalledWith(expect.any(String), null);
  });

  it("échec du renouvellement : aucune exception, mode dégradé", async () => {
    const s = setup();
    hook(s, 5);
    await flush();
    s.connections[0]!.renew.mockRejectedValueOnce(new Error("jeton refusé"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RENEW_BEFORE_EXPIRY_MS);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEGRADED_POLL_MS);
    });
    expect(s.refresh).toHaveBeenCalled();
  });

  it("échec de jeton : mode dégradé silencieux, relecture par intervalle, visibilité et réseau", async () => {
    const s = setup();
    s.getToken.mockResolvedValue({ ok: false, code: "unavailable" });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    hook(s, 5);
    await flush();
    expect(s.connections).toHaveLength(0);
    act(() => void window.dispatchEvent(new Event("online")));
    expect(s.refresh).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEGRADED_POLL_MS);
    });
    expect(s.refresh).toHaveBeenCalledTimes(2);
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("jeton qui lève (Server Action en panne) : pas d'exception, mode dégradé", async () => {
    const s = setup();
    s.getToken.mockRejectedValue(new Error("boom"));
    hook(s, 5);
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEGRADED_POLL_MS);
    });
    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it("SDK introuvable (chargement en échec) : mode dégradé silencieux", async () => {
    const s = setup();
    s.loadSdk.mockRejectedValue(new Error("chunk"));
    hook(s, 5);
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEGRADED_POLL_MS);
    });
    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it("canal en échec (jeton refusé par Ably) : mode dégradé, l'intervalle relit ; connecté, il se tait", async () => {
    const s = setup();
    hook(s, 5);
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEGRADED_POLL_MS);
    });
    expect(s.refresh).not.toHaveBeenCalled();
    act(() => s.connections[0]!.options.onDegraded());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEGRADED_POLL_MS);
    });
    expect(s.refresh).toHaveBeenCalledTimes(1);
    act(() => s.connections[0]!.options.onLive());
    expect(s.refresh).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEGRADED_POLL_MS * 3);
    });
    expect(s.refresh).toHaveBeenCalledTimes(2);
  });

  it("démontage : connexion fermée, minuteries et écouteurs retirés", async () => {
    const s = setup();
    const { unmount } = hook(s, 5);
    await flush();
    const conn = s.connections[0]!;
    unmount();
    expect(conn.close).toHaveBeenCalledTimes(1);
    act(() => void window.dispatchEvent(new Event("online")));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RENEW_BEFORE_EXPIRY_MS * 3);
    });
    expect(s.refresh).not.toHaveBeenCalled();
    expect(conn.renew).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("démontage avant la fin du chargement : aucune connexion ne reste ouverte", async () => {
    const s = setup();
    let release!: (c: SyncConnect) => void;
    s.loadSdk.mockReturnValue(new Promise<SyncConnect>((r) => (release = r)));
    const { unmount } = hook(s, 5);
    await flush();
    unmount();
    release((options) => {
      const c: Connection = { options, renew: vi.fn(), close: vi.fn() };
      s.connections.push(c);
      return c;
    });
    await flush();
    expect(s.live()).toHaveLength(0);
  });

  it("StrictMode : une seule connexion vivante", async () => {
    const s = setup();
    renderHook(
      () =>
        useShoppingSync({
          rev: 5,
          getToken: s.getToken,
          refresh: s.refresh,
          loadSdk: s.loadSdk,
        }),
      { wrapper: StrictMode },
    );
    await flush();
    expect(s.live()).toHaveLength(1);
  });

  it("changer de fonction de jeton ou de relecture à chaque rendu ne reconnecte pas", async () => {
    const s = setup();
    const { rerender } = renderHook(
      ({ n }: { n: number }) =>
        useShoppingSync({
          rev: 5,
          getToken: async () => (n >= 0 ? OK : OK),
          refresh: () => s.refresh(n),
          loadSdk: s.loadSdk,
        }),
      { initialProps: { n: 0 } },
    );
    await flush();
    rerender({ n: 1 });
    await flush();
    expect(s.connections).toHaveLength(1);
    act(() => void window.dispatchEvent(new Event("online")));
    expect(s.refresh).toHaveBeenCalledWith(1);
  });

  it("rien n'est écrit dans la console, jeton ni lien", async () => {
    const s = setup();
    const spies = (["log", "info", "warn", "error", "debug"] as const).map(
      (m) => vi.spyOn(console, m).mockImplementation(() => {}),
    );
    hook(s, 5);
    await flush();
    act(() => s.connections[0]!.options.onSignal({ rev: 6 }));
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe("l'écho des écritures du porteur de l'écran", () => {
  it("un ajout du porteur ne déclenche aucune relecture : l'écho porte le rev déjà renvoyé", async () => {
    const s = setup();
    const { result } = hook(s, 5);
    await flush();
    const { onSignal } = s.connections[0]!.options;

    await act(async () => {
      await result.current.trackWrite(async () => {
        onSignal({ rev: 6 });
        return { ok: true, result: { rev: 6 } };
      });
    });
    act(() => onSignal({ rev: 6 }));

    expect(s.refresh).not.toHaveBeenCalled();
  });

  it("ajouts enchaînés : le signal du premier, déjà au rev du second, ne relit pas", async () => {
    const s = setup();
    const { result } = hook(s, 5);
    await flush();
    const { onSignal } = s.connections[0]!.options;

    await act(async () => {
      await result.current.trackWrite(async () => ({
        ok: true,
        result: { rev: 6 },
      }));
      const second = result.current.trackWrite(async () => ({
        ok: true,
        result: { rev: 7 },
      }));
      onSignal({ rev: 7 });
      await second;
    });
    act(() => onSignal({ rev: 7 }));

    expect(s.refresh).not.toHaveBeenCalled();
  });

  it("un signal plus récent que nos écritures (autre appareil) relit une fois, à la fin de l'écriture", async () => {
    const s = setup();
    const { result } = hook(s, 5);
    await flush();
    const { onSignal } = s.connections[0]!.options;

    await act(async () => {
      await result.current.trackWrite(async () => {
        onSignal({ rev: 9 });
        expect(s.refresh).not.toHaveBeenCalled();
        return { ok: true, result: { rev: 6 } };
      });
    });

    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it("écriture en échec : aucun rev noté, un signal reçu pendant l'appel relit ensuite", async () => {
    const s = setup();
    const { result } = hook(s, 5);
    await flush();
    const { onSignal } = s.connections[0]!.options;

    await act(async () => {
      await result.current
        .trackWrite(async () => {
          onSignal({ rev: 6 });
          throw new Error("panne");
        })
        .catch(() => {});
    });

    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it("hors écriture du porteur, un signal plus récent relit toujours", async () => {
    const s = setup();
    const { result } = hook(s, 5);
    await flush();
    await act(async () => {
      await result.current.trackWrite(async () => ({
        ok: true,
        result: { rev: 6 },
      }));
    });

    act(() => s.connections[0]!.options.onSignal({ rev: 7 }));

    expect(s.refresh).toHaveBeenCalledTimes(1);
  });
});

describe("la modification du porteur de l'écran reste optimiste", () => {
  it("l'affichage change dans le geste, avant tout await, même quand un signal arrive", async () => {
    const s = setup();
    let resolveAction!: () => void;
    function Screen() {
      useShoppingSync({
        rev: 5,
        getToken: s.getToken,
        refresh: s.refresh,
        loadSdk: s.loadSdk,
      });
      const [checked, setChecked] = useOptimistic(
        false,
        (_c, next: boolean) => next,
      );
      const [, start] = useTransition();
      return (
        <button
          onClick={() =>
            start(async () => {
              setChecked(true);
              await new Promise<void>((r) => (resolveAction = r));
            })
          }
        >
          {checked ? "coché" : "décoché"}
        </button>
      );
    }
    render(<Screen />);
    await flush();
    fireEvent.click(screen.getByRole("button"));
    // Vérifié juste après le clic, avant tout await (gotcha useOptimistic).
    expect(screen.getByRole("button").textContent).toBe("coché");
    act(() => s.connections[0]!.options.onSignal({ rev: 6 }));
    expect(screen.getByRole("button").textContent).toBe("coché");
    await act(async () => resolveAction());
  });
});
