import { describe, expect, it } from "vitest";
import {
  initialVisibility,
  nextVisibility,
  type Visibility,
} from "./tab-bar-visibility";

const page = {
  viewportHeight: 800,
  scrollHeight: 5000,
  blocked: false,
  userDriven: true,
  layoutShrunk: false,
};
const run = (
  state: Visibility,
  ys: number[],
  over: Partial<typeof page> = {},
) =>
  ys.reduce(
    (s, scrollY) => nextVisibility(s, { ...page, ...over, scrollY }),
    state,
  );

describe("nextVisibility", () => {
  it("reste visible sous 8 px de descente", () => {
    expect(run(initialVisibility, [3, 7]).hidden).toBe(false);
  });

  it("se cache après 8 px cumulés vers le bas", () => {
    expect(run(initialVisibility, [100, 104, 109]).hidden).toBe(true);
  });

  it("revient après 8 px de remontée quand scrollY < une hauteur d'écran", () => {
    const hidden = run(initialVisibility, [100, 200]);
    expect(hidden.hidden).toBe(true);
    expect(run(hidden, [195]).hidden).toBe(true);
    expect(run(hidden, [190]).hidden).toBe(false);
  });

  it("reste cachée en remontant plus bas qu'un écran du haut", () => {
    const state = run(initialVisibility, [100, 1600, 1400, 1200]);
    expect(state.hidden).toBe(true);
  });

  it("revient en haut de page et à scrollY ≤ 0", () => {
    const state = run(initialVisibility, [100, 1600, 1500]);
    expect(run(state, [0]).hidden).toBe(false);
    expect(run(state, [-20]).hidden).toBe(false);
  });

  it("ne se cache jamais si la page ne défile pas", () => {
    expect(
      run(initialVisibility, [0, 50, 100], { scrollHeight: 801 }).hidden,
    ).toBe(false);
  });

  it("est visible de force quand bloquée", () => {
    const hidden = run(initialVisibility, [100, 200]);
    expect(run(hidden, [300], { blocked: true }).hidden).toBe(false);
  });

  it("ignore les sauts de scrollY pendant un blocage", () => {
    const blocked = run(initialVisibility, [100, 0, 400, 0, 900], {
      blocked: true,
    });
    expect(blocked.hidden).toBe(false);
    // à la levée du blocage, la référence est la dernière position : pas de cache immédiat
    expect(run(blocked, [903]).hidden).toBe(false);
    expect(run(blocked, [909]).hidden).toBe(true);
  });

  it("ne se cache pas sur un défilement sans geste (lecteur d'écran, contacteur)", () => {
    const state = run(initialVisibility, [100, 300, 600], {
      userDriven: false,
    });
    expect(state.hidden).toBe(false);
  });

  it("repart de zéro après un défilement sans geste : 8 px de geste suivants suffisent, pas plus", () => {
    const quiet = run(initialVisibility, [100, 600], { userDriven: false });
    expect(run(quiet, [604]).hidden).toBe(false);
    expect(run(quiet, [609]).hidden).toBe(true);
  });

  it("laisse toujours la barre revenir, même sans geste", () => {
    const hidden = run(initialVisibility, [100, 400]);
    expect(run(hidden, [380], { userDriven: false }).hidden).toBe(false);
  });

  it("ignore la remontée due à une page qui raccourcit (défilement ramené au bas de page)", () => {
    const hidden = run(initialVisibility, [100, 700]);
    const clamped = run(hidden, [680, 630], { layoutShrunk: true });
    expect(clamped.hidden).toBe(true);
    // la mesure repart de la nouvelle position : un vrai geste de 8 px la rend ensuite
    expect(run(clamped, [625]).hidden).toBe(true);
    expect(run(clamped, [621]).hidden).toBe(false);
  });
  describe("rebond élastique (hors de [0, max])", () => {
    // Page de 5000 px, écran de 800 : max = 4200.
    const hiddenAtBottom = () => run(initialVisibility, [100, 2000, 4200]);

    it("reste cachée quand scrollY dépasse le max puis revient au max", () => {
      const state = hiddenAtBottom();
      expect(state.hidden).toBe(true);
      expect(run(state, [4230, 4260, 4230, 4200]).hidden).toBe(true);
    });

    it("ne lit pas le retour du rebond comme une remontée, même dans les bornes", () => {
      const state = hiddenAtBottom();
      // retour du rebond qui finit 20 px sous le max (page qui se tasse) : premier retour dans les bornes ignoré
      expect(run(state, [4260, 4180]).hidden).toBe(true);
      // la mesure repart de là : une vraie remontée de 8 px la ramène (ici scrollY < écran impossible, elle reste cachée)
      expect(run(state, [4260, 4180, 4100]).hidden).toBe(true);
    });

    it("un rebond du bas ne change pas l'état d'une barre visible", () => {
      const shown = run(initialVisibility, [3]);
      expect(run(shown, [4300, 4200], { scrollHeight: 5000 }).hidden).toBe(
        false,
      );
    });

    it("sur une page de moins de deux écrans, le rebond du bas ne la fait pas revenir", () => {
      // max = 600 < une hauteur d'écran : le bas de page est aussi « le haut » selon la règle des 800 px
      const short = { scrollHeight: 1400 };
      const state = run(initialVisibility, [100, 400, 600], short);
      expect(state.hidden).toBe(true);
      expect(run(state, [640, 620, 600], short).hidden).toBe(true);
    });

    it("une vraie remontée après le rebond fait revenir la barre dans le premier écran", () => {
      const short = { scrollHeight: 1400 };
      const state = run(initialVisibility, [100, 400, 600], short);
      expect(run(state, [640, 600, 560, 500], short).hidden).toBe(false);
    });

    it("rebond du haut (scrollY < 0) puis retour : la barre reste visible, mesure remise au haut", () => {
      const state = run(initialVisibility, [100, 300]);
      const top = run(state, [-30, -10, 0]);
      expect(top.hidden).toBe(false);
      expect(run(top, [5]).hidden).toBe(false);
      expect(run(top, [9]).hidden).toBe(true);
    });
  });
});
