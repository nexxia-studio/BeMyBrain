"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 3 · DENSITY 6.
// Contrôle segmenté de `/lists` : Courses · Wishlist · Bucket List, en tête de chaque liste. Même pilule que
// ViewSwitch et la bascule Privé / Pro (DESIGN.md § 5) : verre, creux `pill-track`, segment actif `pill-active`.
// Navigation, pas préférence : `nav` + liens, `aria-current="page"` sur la liste ouverte (route lue par
// `usePathname`). Chaque segment fait au moins 44 px ; trois libellés tiennent à 390 px (`text-small`, `flex-1`).
// Liens en `<a>` simples, jamais `next/link` : `/lists/wishlist` porte sa propre CSP (`img-src https:`), posée
// par le document ; entrer ou sortir par navigation côté client garderait la CSP du document d'origine
// (docs/gotchas.md, tâche 44). Le rechargement complet est voulu : aucune animation de glissement.
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";

import { LISTS_PATH } from "@/components/shell/nav-items";
import { cn } from "@/lib/utils";

const SEGMENTS = [
  { key: "shopping", href: `${LISTS_PATH}/shopping` },
  { key: "wishlist", href: `${LISTS_PATH}/wishlist` },
  { key: "bucket", href: `${LISTS_PATH}/bucket` },
] as const;

export function ListsSegments() {
  const t = useTranslations("listsNav");
  const pathname = usePathname();

  return (
    <nav aria-label={t("label")} className="glass w-full max-w-3xl rounded-full">
      <ul className="flex gap-1 rounded-full bg-pill-track p-1">
        {SEGMENTS.map(({ key, href }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={key} className="flex-1">
              <a
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center justify-center rounded-full px-3 text-small font-semibold no-underline focus-visible:outline-ring",
                  active
                    ? "bg-pill-active text-foreground shadow-raised"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(key)}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
