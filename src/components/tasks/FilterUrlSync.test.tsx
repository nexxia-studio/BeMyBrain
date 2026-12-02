import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.hoisted(() => vi.fn());
let currentSearch = "";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/tasks",
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

import { FilterUrlSync } from "./FilterUrlSync";

const ID = "33333333-3333-4333-8333-333333333333";

beforeEach(() => vi.clearAllMocks());

describe("FilterUrlSync", () => {
  it("retire de l'adresse un filtre que la page a ignoré, en gardant le reste", () => {
    currentSearch = `completed=1&client=${ID}`;
    render(<FilterUrlSync filters={{ client: null, category: null }} />);

    expect(replace).toHaveBeenCalledWith("/tasks?completed=1");
  });

  it("n'écrit ni ne lit aucun cookie", () => {
    const cookieSet = vi.spyOn(document, "cookie", "set");
    const cookieGet = vi.spyOn(document, "cookie", "get");
    currentSearch = `client=${ID}`;
    render(<FilterUrlSync filters={{ client: null, category: null }} />);

    expect(replace).toHaveBeenCalled();
    expect(cookieSet).not.toHaveBeenCalled();
    expect(cookieGet).not.toHaveBeenCalled();
    cookieSet.mockRestore();
    cookieGet.mockRestore();
  });

  it("ne touche à rien quand le filtre est retenu", () => {
    currentSearch = `client=${ID}`;
    render(<FilterUrlSync filters={{ client: ID, category: null }} />);

    expect(replace).not.toHaveBeenCalled();
  });
});
