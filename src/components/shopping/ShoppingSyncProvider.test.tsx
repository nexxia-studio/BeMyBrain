import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const sync = vi.hoisted(() => vi.fn());
const routerRefresh = vi.hoisted(() => vi.fn());
vi.mock("./useShoppingSync", () => ({ useShoppingSync: sync }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: routerRefresh }),
}));

import { ShoppingSyncProvider } from "./ShoppingSyncProvider";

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
});
