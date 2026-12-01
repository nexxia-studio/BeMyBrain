import { THEME_COLOR, THEME_COLOR_DARK } from "@/lib/theme";
import {
  dataThemeFor,
  serializeThemeCookie,
  type ThemePreference,
} from "@/lib/theme-preference";

// Applique le thème au document sans rechargement : data-theme sur <html> (absent = système) et les
// balises theme-color / color-scheme posées par le layout. Leur `content` seul est modifié (jamais ajoutées
// ni retirées : elles appartiennent à React). Une couleur de barre qui retarderait corrige au rechargement.
export function applyTheme(pref: ThemePreference): void {
  const root = document.documentElement;
  const forced = dataThemeFor(pref);
  if (forced) root.dataset.theme = forced;
  else delete root.dataset.theme;

  const systemDark =
    window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  for (const meta of document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]',
  )) {
    const dark = forced
      ? forced === "dark"
      : meta.media.includes("dark") ||
        (!meta.media.includes("light") && systemDark);
    meta.content = dark ? THEME_COLOR_DARK : THEME_COLOR;
  }
  for (const meta of document.querySelectorAll<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  )) {
    meta.content = forced ?? "light dark";
  }
}

// Cookie non httpOnly, comme celui des tableaux (gotchas) : posé au clic, lu par le layout au prochain rendu.
export function writeThemeCookie(pref: ThemePreference): void {
  document.cookie = serializeThemeCookie(
    pref,
    window.location.protocol === "https:",
  );
  applyTheme(pref);
}
