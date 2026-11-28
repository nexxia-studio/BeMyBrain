import type { Metadata } from "next";

// Page invitée (liste partagée par lien, sans compte) : hors index, aucun référent. Aucune garde ici : le 404
// d'un lien invalide est levé par la page (`notFound()`), dont `[token]/not-found.tsx` est la frontière ; le
// `notFound()` d'un layout n'était pas rattrapé par `not-found.tsx` (shell d'erreur vide, mesuré sur `next start`).
// Pas de `loading.tsx` sur cette route : le statut 404 part avant tout flux (gotcha `notFound()` et `loading.tsx`).
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function GuestLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
