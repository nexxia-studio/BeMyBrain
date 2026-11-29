import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const trackWrite = vi.hoisted(() => vi.fn());
const sync = vi.hoisted(() => vi.fn());
const routerRefresh = vi.hoisted(() => vi.fn());
vi.mock("./useShoppingSync", () => ({
  useShoppingSync: (options: unknown) => {
    sync(options);
    return { trackWrite };
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: routerRefresh }),
}));

import { ShoppingSyncProvider, useTrackWrite } from "./ShoppingSyncProvider";

describe("ShoppingSyncProvider", () => {
  it("rend ses enfants et relit la page par router.refresh() par défaut", () => {
    const getToken = vi.fn();
    render(
      <ShoppingSyncProvider rev={7} getToken={getToken}>
        <p>Courses</p>
      </ShoppingSyncProvider>,
    );
    expect(screen.getByText("Courses")).toBeTruthy();
    const options = sync.mock.calls[0]![0];
    expect(options.rev).toBe(7);
    expect(options.getToken).toBe(getToken);
    options.refresh();
    expect(routerRefresh).toHaveBeenCalledTimes(1);
  });

  it("donne le suivi des écritures aux enfants ; sans fournisseur, l'appel passe tel quel", async () => {
    let tracked: ReturnType<typeof useTrackWrite> | undefined;
    function Probe() {
      tracked = useTrackWrite();
      return null;
    }
    render(
      <ShoppingSyncProvider rev={1} getToken={vi.fn()}>
        <Probe />
      </ShoppingSyncProvider>,
    );
    expect(tracked).toBe(trackWrite);

    render(<Probe />);
    await expect(tracked!(async () => 42)).resolves.toBe(42);
  });
});
