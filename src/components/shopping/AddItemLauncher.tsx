"use client";

// Curseurs nexxia-design (BRAIN-83) : VARIANCE 3 · MOTION 3 · DENSITY 6.
// Bouton rond des Courses sous 1024 px (jeton `fab` de DESIGN.md : 56 px, `bg-primary`, `shadow-fab`), en bas à
// droite, qui ouvre la saisie d'article. Icône panier avec « + » (distincte du « + » central de la barre).
// Clavier iOS (gotcha « Clavier iOS ») : le tap focalise tout de suite un champ relais toujours monté, de façon
// synchrone dans le geste ; la saisie se monte au rendu suivant, prend le focus (`QuickAddField`, mode `onClose`)
// et iOS garde le clavier d'un champ à l'autre. Le relais : police 16 px (sinon zoom), fixe, `preventScroll`.
// Position : au-dessus de la barre d'onglets, qui descend avec elle quand elle se cache (`data-tabbar-hidden`).
// `lg:hidden` : le rendu serveur montre toujours ce bouton (jsdom aussi : pas de matchMedia) ; dès 1024 px le CSS le
// masque avant l'hydratation, qui bascule ensuite vers le champ collant.
// Glisser d'un rayon (`AisleDragContext`) : le bouton s'efface et devient inerte, sans animation en mouvement réduit.
// Fermeture : le focus est rendu au bouton rond s'il n'est plus nulle part. Ne dépend que du contexte de la barre (faux par défaut, page
// invitée comprise) : aucun import de `src/app/(app)` (bundle de /l/<jeton>). `reserveTabBar` : faux côté invité.
import { ShoppingCartPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useTabBarHidden } from "../shell/TabBarVisibility";
import { useAisleDragging } from "./aisle-drag-context";
import { QuickAddField } from "./QuickAddField";

type AddItemLauncherProps = {
  onSubmit: (label: string) => Promise<string | null>;
  reserveTabBar?: boolean;
};

export function AddItemLauncher({
  onSubmit,
  reserveTabBar = true,
}: AddItemLauncherProps) {
  const t = useTranslations("shopping");
  const tabBarHidden = useTabBarHidden();
  const dragging = useAisleDragging();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const relayRef = useRef<HTMLInputElement>(null);
  const wasOpen = useRef(false);

  function openField() {
    // Synchrone, dans le geste : le clavier d'iOS s'ouvre sur le relais, puis passe au vrai champ.
    relayRef.current?.focus({ preventScroll: true });
    setOpen(true);
  }

  useEffect(() => {
    // Fermeture : focus rendu au bouton (revenu dans le DOM visible à ce rendu), seulement s'il n'est nulle part
    // (« Fermer », Échap) ; sorti vers un autre élément, il y reste.
    const focusLost =
      document.activeElement === null ||
      document.activeElement === document.body;
    if (wasOpen.current && !open && focusLost)
      buttonRef.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        hidden={open}
        onClick={openField}
        aria-label={t("quickAdd.open")}
        data-tabbar-hidden={tabBarHidden ? "true" : "false"}
        data-dragging={dragging ? "true" : "false"}
        // Pendant un glisser de rayon : invisible et inerte (ne recouvre ni la poignée ni la cible du dépôt).
        inert={dragging}
        className={`fixed right-page z-(--z-sticky) flex size-14 lg:hidden items-center justify-center rounded-full bg-primary text-primary-foreground shadow-fab transition-[bottom,opacity] duration-300 ease-(--ease-out-expo) data-[dragging=true]:opacity-0 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
          reserveTabBar
            ? "bottom-tabbar-reserve data-[tabbar-hidden=true]:bottom-tabbar-offset"
            : "bottom-tabbar-offset"
        }`}
      >
        <ShoppingCartPlus
          aria-hidden="true"
          className="size-6"
          strokeWidth={2}
        />
      </button>
      {open && (
        <QuickAddField
          onSubmit={onSubmit}
          reserveTabBar={reserveTabBar}
          onClose={() => setOpen(false)}
        />
      )}
      <input
        ref={relayRef}
        data-add-item-relay=""
        aria-hidden="true"
        tabIndex={-1}
        autoComplete="off"
        className="pointer-events-none fixed top-0 left-0 size-px text-base opacity-0"
      />
    </>
  );
}
