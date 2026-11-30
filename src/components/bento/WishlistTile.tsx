// Curseurs nexxia-design (DESIGN.md § 1, tableau de bord) : VARIANCE 4 · MOTION 5 · DENSITY 5.
// Tuile « Wishlist » (spec listes, « Tuile Wishlist », PR C) : tuile de verre (DESIGN.md § 5–6), côté Privé
// seulement. Le nombre de souhaits non achetés (`text-stat`) ; vide : l'état vide compact partagé
// (TileCompactEmpty, hauteur du givre). Toute la tuile est un seul lien vers `/lists/wishlist` (zone ≥ 44 px),
// vide comme pleine.
// Lien en `<a>` simple, jamais `next/link` : `/lists/wishlist` porte sa propre CSP (`img-src https:`), posée par
// le document ; une navigation côté client garderait celle du tableau de bord et bloquerait les images
// (docs/gotchas.md, tâche 44). Même raison pour le contrôle segmenté de `/lists`.
// Lecture en échec : un message, le reste du tableau de bord s'affiche. À la hauteur de son contenu.
// Mouvement : enveloppe animée par GSAP (révélation, bascule), surface par Motion (survol) : jamais le même
// élément (ADR-006).
import { useTranslations } from "next-intl";

import { LISTS_PATH } from "@/components/shell/nav-items";
import { cn } from "@/lib/utils";
import type { DashboardTile } from "@/modules/dashboard/tiles";

import { GLASS_TILE_BODY_CLASSES, tileClasses } from "./tile-sizes";
import { TileCompactEmpty } from "./TileCompactEmpty";
import { TileHeading } from "./TileHeading";
import { TileSurface } from "./TileSurface";

const WISHLIST_PATH = `${LISTS_PATH}/wishlist`;

type WishlistTileProps = {
  /** Tuile Wishlist du côté Privé. */
  tile: DashboardTile;
  /** Souhaits non achetés (`loadWishlistCount`) ; null si la lecture a échoué. */
  count: number | null;
};

export function WishlistTile({ tile, count }: WishlistTileProps) {
  const t = useTranslations("dashboard.tiles");
  const linkClasses =
    "flex min-h-11 grow flex-col gap-4 text-foreground no-underline hover:text-foreground focus-visible:outline-ring";

  return (
    // Enveloppe : animée par GSAP (révélation, bascule) ; la surface dedans l'est par Motion.
    <div
      data-signature="reveal"
      data-testid={`tile-${tile.id}`}
      data-tile={tile.id}
      data-side={tile.side}
      className={cn("flex", tileClasses(tile.size))}
    >
      <TileSurface
        className={cn("glass rounded-tile", GLASS_TILE_BODY_CLASSES)}
      >
        {count === null ? (
          <>
            <TileHeading tile={tile} />
            <p role="status" className="text-small text-foreground">
              {t("wishlist.error")}
            </p>
          </>
        ) : (
          <a href={WISHLIST_PATH} className={linkClasses}>
            {count > 0 ? (
              <>
                <TileHeading tile={tile} />
                <p className="flex flex-col gap-0.5">
                  <span data-testid="wishlist-count" className="text-stat">
                    {count}
                  </span>
                  <span className="text-small text-muted-foreground">
                    {t("wishlist.toBuy", { count })}
                  </span>
                </p>
              </>
            ) : (
              <TileCompactEmpty tile={tile} />
            )}
          </a>
        )}
      </TileSurface>
    </div>
  );
}
