import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FullReload } from "./FullReload";

describe("FullReload", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("charge la cible par une vraie navigation, pas par le routeur", () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });

    render(<FullReload to="/lists/wishlist" />);

    expect(assign).toHaveBeenCalledExactlyOnceWith("/lists/wishlist");
  });
});
