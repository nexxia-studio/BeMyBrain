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
  extra: { height?: number; scrollHeight?: number } = {},
) {
  act(() => {
    setPage({ scrollY, ...extra });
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
