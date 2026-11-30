"use client";

// Curseurs nexxia-design (DESIGN.md § 1, coque) : VARIANCE 4 · MOTION 2 · DENSITY 5.
// Choix du thème (BRAIN-77) : trois radios Clair / Sombre / Système dans une pilule, même gabarit que
// LocalePicker. Préférence d'affichage de l'appareil : cookie posé au clic, effet immédiat (theme-cookie),
// aucun aller-retour serveur. Les vrais <input type="radio"> restent dans le DOM (clavier : flèches) ;
// la pilule est leur étiquette, cible ≥ 44 px. Placeholder de la reprise par BRAIN-30 (préférence du membre).
import { useTranslations } from "next-intl";
import { useState } from "react";

import { writeThemeCookie } from "@/lib/theme-cookie";
import type { ThemePreference } from "@/lib/theme-preference";
import { cn } from "@/lib/utils";

const CHOICES = [
  "light",
  "dark",
  "system",
] as const satisfies readonly ThemePreference[];

type ThemePickerProps = {
  /** Préférence lue du cookie par le serveur. */
  preference: ThemePreference;
};

export function ThemePicker({ preference }: ThemePickerProps) {
  const t = useTranslations("settings.appearance");
  const [current, setCurrent] = useState(preference);

  function choose(next: ThemePreference) {
    setCurrent(next);
    writeThemeCookie(next);
  }

  return (
    <div
      role="radiogroup"
      aria-label={t("title")}
      className="grid grid-cols-3 gap-1 self-start rounded-full bg-pill-track p-1"
    >
      {CHOICES.map((value) => {
        const active = value === current;
        return (
          <label
            key={value}
            className={cn(
              "flex min-h-11 cursor-pointer items-center justify-center rounded-full px-4.5 text-body font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring lg:px-5.5",
              active
                ? "bg-pill-active text-foreground shadow-raised"
                : "text-muted-foreground",
            )}
          >
            <input
              type="radio"
              name="theme"
              value={value}
              checked={active}
              onChange={() => choose(value)}
              className="sr-only"
            />
            {t(value)}
          </label>
        );
      })}
    </div>
  );
}
