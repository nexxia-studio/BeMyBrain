import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTabBarVisibility } from "./use-tab-bar-visibility";

function setPage({
  scrollY,
  height = 800,
  scrollHeight = 3000,
}: {
  scrollY: number;
  height?: number;
  scrollHeight?: number;
}) {
  Object.defineProperty(window, "scrollY", {
    value: scrollY,
    configurable: true,
  });
  Object.defineProperty(window, "innerHeight", {
    value: height,
    configurable: true,
  });
  Object.defineProperty(document.documentElement, "scrollHeight", {
    value: scrollHeight,
    configurable: true,
  });
}

function scrollTo(
  scrollY: number,
  extra: { height?: number; scrollHeight?: number; gesture?: boolean } = {},
) {
  const { gesture = true, ...page } = extra;
  act(() => {
    if (gesture) fireEvent.wheel(window);
    setPage({ scrollY, ...page });
    fireEvent.scroll(window);
  });
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  setPage({ scrollY: 0 });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("useTabBarVisibility", () => {
  it("cache la barre en descendant et la rend en remontant", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    expect(result.current).toBe(false);

    scrollTo(100);
    expect(result.current).toBe(true);
    scrollTo(200);
    expect(result.current).toBe(true);

    scrollTo(180);
    expect(result.current).toBe(false);
  });

  it("garde l'état d'un appel à l'autre (petits pas cumulés sous le seuil ignorés)", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    scrollTo(100);
    scrollTo(300);
    scrollTo(297);
    expect(result.current).toBe(true);
    scrollTo(290);
    expect(result.current).toBe(false);
  });

  it("reste cachée plus bas qu'un écran en remontant, et revient tout en haut", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    const page = { height: 800, scrollHeight: 4000 };

    scrollTo(1700, page);
    expect(result.current).toBe(true);
    scrollTo(1500, page);
    expect(result.current).toBe(true);

    scrollTo(0, page);
    expect(result.current).toBe(false);
  });

  it("reste visible quand la page ne défile pas", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    scrollTo(50, { scrollHeight: 800 });
    scrollTo(200, { scrollHeight: 800 });
    expect(result.current).toBe(false);
  });

  it("est visible quand un champ est focalisé", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    const input = document.createElement("input");
    document.body.append(input);

    scrollTo(100);
    scrollTo(300);
    expect(result.current).toBe(true);

    act(() => input.focus());
    expect(result.current).toBe(false);
  });

  it("est visible tant qu'un dialogue est monté", async () => {
    const { result } = renderHook(() => useTabBarVisibility());
    scrollTo(100);
    scrollTo(300);
    expect(result.current).toBe(true);

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    await act(async () => {
      document.body.append(dialog);
      await Promise.resolve();
    });
    expect(result.current).toBe(false);
  });

  it("ne cache pas la barre sur un défilement sans geste", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    scrollTo(100, { gesture: false });
    scrollTo(400, { gesture: false });
    expect(result.current).toBe(false);
  });

  it.each([
    ["touchmove", () => fireEvent.touchMove(window)],
    ["wheel", () => fireEvent.wheel(window)],
    ["pointerdown", () => fireEvent.pointerDown(window)],
    [
      "keydown (flèche bas)",
      () => fireEvent.keyDown(window, { key: "ArrowDown" }),
    ],
    ["keydown (Espace)", () => fireEvent.keyDown(window, { key: " " })],
    [
      "keydown (PageDown)",
      () => fireEvent.keyDown(window, { key: "PageDown" }),
    ],
  ])(
    "cache la barre quand le défilement suit un geste : %s",
    (_name, gesture) => {
      const { result } = renderHook(() => useTabBarVisibility());
      act(() => gesture());
      scrollTo(100, { gesture: false });
      scrollTo(300, { gesture: false });
      expect(result.current).toBe(true);
    },
  );

  it("ignore une touche qui ne défile pas (lettre)", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    act(() => {
      fireEvent.keyDown(window, { key: "a" });
    });
    scrollTo(100, { gesture: false });
    scrollTo(300, { gesture: false });
    expect(result.current).toBe(false);
  });

  it("ne tient plus compte d'un geste vieux de plus de 500 ms", () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useTabBarVisibility());
      act(() => {
        fireEvent.wheel(window);
      });
      vi.advanceTimersByTime(600);
      scrollTo(100, { gesture: false });
      scrollTo(300, { gesture: false });
      expect(result.current).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("garde la barre visible tant que le focus est dans la barre", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    const bar = document.createElement("nav");
    bar.setAttribute("data-tab-bar", "");
    const link = document.createElement("a");
    link.href = "/x";
    bar.append(link);
    document.body.append(bar);
    act(() => link.focus());

    scrollTo(100);
    scrollTo(400);
    expect(result.current).toBe(false);

    act(() => link.blur());
    scrollTo(500);
    scrollTo(700);
    expect(result.current).toBe(true);
  });

  it("ne fait rien sur ordinateur", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const { result } = renderHook(() => useTabBarVisibility());
    scrollTo(100);
    scrollTo(300);
    expect(result.current).toBe(false);
  });
});
