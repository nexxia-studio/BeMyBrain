"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Image d'un souhait (URL https posée par l'aperçu de lien du serveur, jamais saisie à la main). L'adresse est
// distante : la CSP de `/lists/wishlist` (seule route) l'autorise (`img-src https:`, tâche 44). Aucun `next/image`
// (il passerait par notre serveur : proxy d'images = ticket noté). Chaque image : `referrerPolicy="no-referrer"`
// (le site du produit ne sait pas d'où l'on vient), chargement différé, décodage asynchrone, dimensions fixes
// (aucun saut de mise en page), repli neutre (une tuile de la charte, icône Gift) quand l'adresse est absente ou
// que le chargement échoue. Décorative (`alt=""`) : le titre du souhait est déjà lu à côté.
// L'erreur d'une image qui échoue avant l'hydratation n'est pas vue par `onError` : l'effet la rattrape.
import { Gift } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

const SIZE_PX = 56;

type WishlistImageProps = {
  src: string | null;
  className?: string;
};

export function WishlistImage({ src, className }: WishlistImageProps) {
  // Adresse dont le chargement a échoué : une nouvelle adresse retente sans effet ni état à remettre à zéro.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0 && img.currentSrc !== "")
      setFailedSrc(src);
  }, [src]);

  if (src === null || failedSrc === src) {
    return (
      <span
        aria-hidden="true"
        data-testid="wishlist-image-fallback"
        className={cn(
          "flex size-14 shrink-0 items-center justify-center rounded-md bg-row text-muted-foreground",
          className,
        )}
      >
        <Gift className="size-5.5" strokeWidth={2} />
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- adresse distante hors `next/image` (voir en-tête)
    <img
      ref={ref}
      src={src}
      alt=""
      width={SIZE_PX}
      height={SIZE_PX}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
      className={cn(
        "size-14 shrink-0 rounded-md bg-row object-cover",
        className,
      )}
    />
  );
}
