// Visibilité de la barre d'onglets au défilement : fonction pure, sans DOM.
const HYSTERESIS_PX = 8;

export type Visibility = {
  hidden: boolean;
  /** Extrême atteint depuis le dernier changement de sens (min si visible, max si cachée). */
  anchor: number;
  /** Rebond élastique en cours (scrollY au-delà de [0, max]) : le premier retour dans les bornes n'a pas de sens. */
  rebounding: boolean;
};

export type VisibilityInput = {
  scrollY: number;
  viewportHeight: number;
  scrollHeight: number;
  /** Clavier, feuille, dialogue, menu ou palette ouverts. */
  blocked: boolean;
  /** Un geste de l'utilisateur (toucher, molette, clavier, pointeur) a eu lieu juste avant ce défilement. */
  userDriven: boolean;
  /** La page vient de raccourcir : le navigateur a pu ramener `scrollY` vers le haut sans geste. */
  layoutShrunk: boolean;
};

export const initialVisibility: Visibility = {
  hidden: false,
  anchor: 0,
  rebounding: false,
};

export function nextVisibility(
  state: Visibility,
  {
    scrollY,
    viewportHeight,
    scrollHeight,
    blocked,
    userDriven,
    layoutShrunk,
  }: VisibilityInput,
): Visibility {
  if (blocked || scrollY <= 0 || scrollHeight <= viewportHeight + 1) {
    return { hidden: false, anchor: Math.max(scrollY, 0), rebounding: false };
  }
  // Rebond élastique du bas (iOS) : scrollY dépasse le max puis revient. Aucun delta n'est lu pendant le rebond, ni au
  // premier retour dans les bornes (il finit à l'intérieur : ce n'est pas une remontée) ; la mesure repart de là.
  // Rebond du haut : scrollY ≤ 0, déjà traité plus haut (barre visible, mesure au haut).
  if (scrollY > scrollHeight - viewportHeight + 1) {
    return { hidden: state.hidden, anchor: state.anchor, rebounding: true };
  }
  if (state.rebounding) {
    return { hidden: state.hidden, anchor: scrollY, rebounding: false };
  }
  // Page raccourcie (réserve de bas de liste qui rétrécit quand la barre se cache) : le défilement ramené au bas de
  // page n'est pas une remontée de l'utilisateur ; on garde l'état et on repart de la position actuelle.
  if (layoutShrunk)
    return { hidden: state.hidden, anchor: scrollY, rebounding: false };
  if (!state.hidden) {
    // Défilement sans geste (VoiceOver, Switch Control) : la barre ne se cache pas, la mesure repart d'ici.
    if (!userDriven)
      return { hidden: false, anchor: scrollY, rebounding: false };
    const anchor = Math.min(state.anchor, scrollY);
    return scrollY - anchor >= HYSTERESIS_PX
      ? { hidden: true, anchor: scrollY, rebounding: false }
      : { hidden: false, anchor, rebounding: false };
  }
  const anchor = Math.max(state.anchor, scrollY);
  return anchor - scrollY >= HYSTERESIS_PX && scrollY < viewportHeight
    ? { hidden: false, anchor: scrollY, rebounding: false }
    : { hidden: true, anchor, rebounding: false };
}
