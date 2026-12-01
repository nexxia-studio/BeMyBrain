// Préférence de thème (BRAIN-77). Module pur, sans zod : importé côté client (voir gotchas).
import { THEME_COLOR, THEME_COLOR_DARK } from "@/lib/theme";

export const THEME_COOKIE = "NEXT_THEME";

const PREFERENCES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof PREFERENCES)[number];

const ONE_YEAR_SECONDS = 31536000;

export function parseThemePreference(raw: string | undefined): ThemePreference {
  return PREFERENCES.find((p) => p === raw) ?? "system";
}

// Absent = le CSS suit prefers-color-scheme.
export function dataThemeFor(pref: ThemePreference): "light" | "dark" | undefined {
  return pref === "system" ? undefined : pref;
}

export type ThemeColor = string | { media: string; color: string }[];

// Valeur de `viewport.themeColor` de Next.
export function themeColorFor(pref: ThemePreference): ThemeColor {
  if (pref === "light") return THEME_COLOR;
  if (pref === "dark") return THEME_COLOR_DARK;
  return [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR_DARK },
  ];
}

export function serializeThemeCookie(pref: ThemePreference, secure: boolean): string {
  const base = `${THEME_COOKIE}=${pref}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax`;
  return secure ? `${base}; Secure` : base;
}
