"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { documentSectionMismatch } from "@/lib/csp-section";

// Section du document, relevée une seule fois par document au premier montage et jamais relue : un
// router.refresh(), une réponse RSC ou un nouveau rendu du layout ne peuvent pas la changer. Elle reste
// celle de la CSP réellement appliquée au document (posée par le proxy).
let documentSection: { value: string | undefined } | undefined;

// Réservé aux tests : un vrai document garde sa valeur jusqu'au rechargement.
export function resetCspSectionGuardForTests() {
  documentSection = undefined;
}

// Garde-fou de section (spec listes-navigation) : la CSP est portée par le document, pas par la navigation
// côté client. Si le chemin n'est plus de la section du document (ou si le marqueur manque), recharger le
// document pour que le proxy pose la bonne CSP. Jamais d'élargissement côté client : seule action possible,
// recharger. Pas de boucle : le document rechargé porte la section de son chemin.
export function CspSectionGuard() {
  const pathname = usePathname();
  // Chemin pour lequel un rechargement a été demandé : un rechargement annulé (beforeunload) est relancé
  // au prochain changement de chemin, sans boucle sur un même chemin.
  const reloadedFor = useRef<string | null>(null);

  useEffect(() => {
    documentSection ??= {
      value: document.documentElement.dataset.cspSection,
    };
    // Chemin brut de usePathname(), jamais décodé.
    if (!documentSectionMismatch(documentSection.value, pathname)) {
      // Chemin compatible : un retour ultérieur sur un chemin incompatible doit pouvoir recharger.
      reloadedFor.current = null;
      return;
    }
    if (reloadedFor.current === pathname) return;
    reloadedFor.current = pathname;
    window.location.reload();
  }, [pathname]);

  return null;
}
