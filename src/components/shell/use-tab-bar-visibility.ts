"use client";

// Visibilité de la barre d'onglets au défilement (mobile et tablette < 1024 px). La règle est dans
// `tab-bar-visibility.ts` ; ici : les écouteurs, le blocage et l'état conservé d'un appel à l'autre.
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

function isBlocked(): boolean {
  return (
    isEditable(document.activeElement) ||
    document.querySelector(OVERLAY_SELECTOR) !== null
  );
}

/** `true` quand la barre doit être cachée. */
export function useTabBarVisibility(): boolean {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const desktop = window.matchMedia?.(DESKTOP_QUERY);
    let state: Visibility = initialVisibility;
    let pending = false;
    let frame = 0;

    const update = () => {
      pending = false;
      const next = desktop?.matches
        ? initialVisibility
        : nextVisibility(state, {
            scrollY: window.scrollY,
            viewportHeight: window.innerHeight,
            scrollHeight: document.documentElement.scrollHeight,
            blocked: isBlocked(),
          });
      state = next;
      setHidden(next.hidden);
    };
    const schedule = () => {
      if (pending) return;
      pending = true;
      frame = requestAnimationFrame(update);
    };

    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    desktop?.addEventListener("change", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      observer.disconnect();
      desktop?.removeEventListener("change", schedule);
      if (pending) cancelAnimationFrame(frame);
    };
  }, []);

  return hidden;
}
