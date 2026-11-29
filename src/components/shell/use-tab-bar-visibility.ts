"use client";

// Visibilité de la barre d'onglets au défilement (mobile et tablette < 1024 px). La règle est dans
// `tab-bar-visibility.ts` ; ici : les écouteurs, le blocage et l'état conservé d'un appel à l'autre.
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import {
  initialVisibility,
  nextVisibility,
  type Visibility,
} from "./tab-bar-visibility";

const DESKTOP_QUERY = "(min-width: 1024px)";
// Une couche est « ouverte » quand elle est dans le DOM : tout composant qui garde son dialogue, menu ou liste
// monté en permanence hors condition (`keepMounted` de Base UI sans `open`) bloquerait la barre visible en permanence.
const OVERLAY_SELECTOR = '[role="dialog"], [role="menu"], [role="listbox"]';

function isEditable(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  if (element.isContentEditable) return true;
  if (
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  )
    return true;
  if (element instanceof HTMLInputElement) {
    return ![
      "button",
      "checkbox",
      "radio",
      "submit",
      "reset",
      "file",
      "range",
      "color",
      "image",
    ].includes(element.type);
  }
  return false;
}

// Un défilement n'est « de l'utilisateur » que si un geste l'a précédé de moins de 500 ms. VoiceOver et Switch
// Control font défiler la page sans aucun de ces événements : la barre ne se cache alors pas (elle resterait
// `inert`, donc plus de navigation). Limite : l'inertie d'un lancer au doigt dépasse 500 ms, mais la barre est déjà
// cachée par le début du geste ; un défilement d'inertie seul ne la cache jamais.
const GESTURE_WINDOW_MS = 500;
// Délai après lequel un raccourcissement de la page n'est plus attribué au fait d'avoir caché la barre.
const HIDE_CAUSE_WINDOW_MS = 600;
const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  " ",
  "Spacebar",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);

function isInTabBar(element: Element | null): boolean {
  return element?.closest("[data-tab-bar]") != null;
}

function isBlocked(): boolean {
  return (
    isEditable(document.activeElement) ||
    // Le focus est dans la barre : ne jamais la cacher (elle deviendrait `inert` et perdrait le focus).
    isInTabBar(document.activeElement) ||
    document.querySelector(OVERLAY_SELECTOR) !== null
  );
}

/** `true` quand la barre doit être cachée. */
export function useTabBarVisibility(): boolean {
  const [hidden, setHidden] = useState(false);
  // Changer de page repart de zéro : état, veto et hauteur mesurée (le veto est lié au contenu de l'ancienne page).
  const pathname = usePathname();
  const [lastPathname, setLastPathname] = useState(pathname);
  if (lastPathname !== pathname) {
    setLastPathname(pathname);
    setHidden(false);
  }

  useEffect(() => {
    const desktop = window.matchMedia?.(DESKTOP_QUERY);
    let state: Visibility = initialVisibility;
    let pending = false;
    let frame = 0;
    let lastScrollHeight = document.documentElement.scrollHeight;
    let lastGesture = Number.NEGATIVE_INFINITY;
    // Veto : se cacher a raccourci la page au point qu'elle ne défile plus (réserve de bas de liste des Courses), la
    // barre est revenue ; sans veto, chaque geste la recacherait puis la rendrait (clignotement). « en attente » jusqu'à
    // ce que la page ait regrandi, puis lié à sa hauteur : un changement de contenu ou de fenêtre le lève.
    let vetoPending = false;
    let vetoHeight: number | null = null;
    // Le veto n'a de sens que si se cacher a causé le raccourcissement : celui-ci suit alors de près le moment où la
    // barre a été cachée. Un raccourcissement tardif (tâche supprimée) n'est pas son fait.
    let hiddenAt = Number.NEGATIVE_INFINITY;

    const update = () => {
      pending = false;
      const scrollHeight = document.documentElement.scrollHeight;
      const layoutShrunk = scrollHeight < lastScrollHeight - 1;
      const grew = scrollHeight > lastScrollHeight + 1;
      lastScrollHeight = scrollHeight;
      if (vetoPending && grew) {
        vetoPending = false;
        vetoHeight = scrollHeight;
      }
      if (vetoHeight !== null && Math.abs(scrollHeight - vetoHeight) > 1)
        vetoHeight = null;
      const next = desktop?.matches
        ? initialVisibility
        : nextVisibility(state, {
            scrollY: window.scrollY,
            viewportHeight: window.innerHeight,
            scrollHeight,
            blocked: isBlocked() || vetoPending || vetoHeight !== null,
            layoutShrunk,
            userDriven: Date.now() - lastGesture <= GESTURE_WINDOW_MS,
          });
      if (
        state.hidden &&
        !next.hidden &&
        layoutShrunk &&
        scrollHeight <= window.innerHeight + 1 &&
        Date.now() - hiddenAt <= HIDE_CAUSE_WINDOW_MS
      )
        vetoPending = true;
      if (!state.hidden && next.hidden) hiddenAt = Date.now();
      state = next;
      setHidden(next.hidden);
    };
    const markGesture = () => {
      lastGesture = Date.now();
    };
    const markKey = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) markGesture();
    };
    const gestures = ["touchmove", "wheel", "pointerdown"] as const;
    const schedule = () => {
      if (pending) return;
      pending = true;
      frame = requestAnimationFrame(update);
    };

    for (const type of gestures)
      window.addEventListener(type, markGesture, {
        passive: true,
        capture: true,
      });
    window.addEventListener("keydown", markKey, {
      passive: true,
      capture: true,
    });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    desktop?.addEventListener("change", schedule);
    return () => {
      for (const type of gestures)
        window.removeEventListener(type, markGesture, { capture: true });
      window.removeEventListener("keydown", markKey, { capture: true });
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      observer.disconnect();
      desktop?.removeEventListener("change", schedule);
      if (pending) cancelAnimationFrame(frame);
    };
  }, [pathname]);

  return hidden;
}
