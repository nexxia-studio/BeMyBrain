import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/lists/shopping" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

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

  it("rebond élastique du bas : la barre cachée ne revient pas (page de moins de deux écrans)", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    const page = { height: 800, scrollHeight: 1400 }; // max = 600 < une hauteur d'écran

    scrollTo(300, page);
    scrollTo(600, page);
    expect(result.current).toBe(true);

    // dépassement puis retour, le retour arrive après la fenêtre de geste (sans geste)
    scrollTo(650, page);
    scrollTo(630, { ...page, gesture: false });
    scrollTo(600, { ...page, gesture: false });
    expect(result.current).toBe(true);
  });

  it("rebond du haut (scrollY < 0) puis retour : barre visible, puis se recache normalement", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    scrollTo(100);
    scrollTo(300);
    expect(result.current).toBe(true);
    scrollTo(-40);
    expect(result.current).toBe(false);
    scrollTo(-10, { gesture: false });
    scrollTo(0, { gesture: false });
    expect(result.current).toBe(false);
    scrollTo(200);
    expect(result.current).toBe(true);
  });

  it("une vraie remontée après le rebond du bas fait revenir la barre dans le premier écran", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    const page = { height: 800, scrollHeight: 1400 };
    scrollTo(300, page);
    scrollTo(600, page);
    scrollTo(650, page);
    scrollTo(600, { ...page, gesture: false });
    scrollTo(500, page);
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

  it("ne rend pas la barre quand la page raccourcit et ramène le défilement vers le haut", () => {
    const { result } = renderHook(() => useTabBarVisibility());
    scrollTo(100, { scrollHeight: 1300 });
    scrollTo(400, { scrollHeight: 1300 });
    expect(result.current).toBe(true);

    scrollTo(300, { scrollHeight: 1200, gesture: false });
    scrollTo(294, { scrollHeight: 1194, gesture: false });
    expect(result.current).toBe(true);

    scrollTo(280, { scrollHeight: 1194 });
    expect(result.current).toBe(false);
  });

  it("ne se recache pas quand se cacher rendrait la page non défilable (pas de clignotement)", () => {
    setPage({ scrollY: 0, scrollHeight: 900 });
    const { result } = renderHook(() => useTabBarVisibility());
    // Page qui défile de 100 px ; cachée, sa réserve de bas de liste rétrécit de 150 px : elle ne défile plus.
    scrollTo(20, { scrollHeight: 900 });
    expect(result.current).toBe(true);
    scrollTo(0, { scrollHeight: 750, gesture: false });
    expect(result.current).toBe(false);
    scrollTo(0, { scrollHeight: 900 });
    expect(result.current).toBe(false);

    scrollTo(30, { scrollHeight: 900 });
    scrollTo(60, { scrollHeight: 900 });
    expect(result.current).toBe(false);

    // Le contenu change : le veto tombe, la barre peut de nouveau se cacher.
    scrollTo(70, { scrollHeight: 2000 });
    scrollTo(100, { scrollHeight: 2000 });
    expect(result.current).toBe(true);
  });

  it("ne pose pas de veto quand la page raccourcit longtemps après que la barre s'est cachée", () => {
    // Seule l'horloge est simulée : le requestAnimationFrame du test reste synchrone.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      setPage({ scrollY: 0, scrollHeight: 1500 });
      const { result } = renderHook(() => useTabBarVisibility());
      scrollTo(100, { scrollHeight: 1500 });
      scrollTo(300, { scrollHeight: 1500 });
      expect(result.current).toBe(true);

      // Une tâche est supprimée plus tard : la page ne défile plus, la barre revient (ce n'est pas le fait de se cacher).
      vi.advanceTimersByTime(5000);
      scrollTo(0, { scrollHeight: 700, gesture: false });
      expect(result.current).toBe(false);

      // La page regrandit : aucun veto, la barre se cache de nouveau au défilement.
      scrollTo(0, { scrollHeight: 2500 });
      scrollTo(100, { scrollHeight: 2500 });
      scrollTo(300, { scrollHeight: 2500 });
      expect(result.current).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("remet le veto à zéro au changement de page", () => {
    nav.pathname = "/lists/shopping";
    setPage({ scrollY: 0, scrollHeight: 900 });
    const { result, rerender } = renderHook(() => useTabBarVisibility());
    scrollTo(20, { scrollHeight: 900 });
    scrollTo(0, { scrollHeight: 750, gesture: false });
    expect(result.current).toBe(false);

    nav.pathname = "/tasks";
    act(() => {
      setPage({ scrollY: 0, scrollHeight: 2000 });
      rerender();
    });
    scrollTo(100, { scrollHeight: 2000 });
    scrollTo(300, { scrollHeight: 2000 });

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
