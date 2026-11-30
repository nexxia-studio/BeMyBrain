import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FullReload } from "./FullReload";

describe("FullReload", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("charge la cible par une vraie navigation qui remplace /login dans l'historique (retour arrière possible)", () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { replace });

    render(<FullReload to="/lists/wishlist" />);

    expect(replace).toHaveBeenCalledExactlyOnceWith("/lists/wishlist");
  });
});
