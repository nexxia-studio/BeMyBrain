import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { THEME_COLOR, THEME_COLOR_DARK } from "@/lib/theme";

// Verrou de la charte (DESIGN.md) : globals.css porte les tokens clés, et aucune couleur
// hors de la référence validée (docs/design/references/dashboard-*.dc.html).
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
const layout = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8");
const design = readFileSync(join(process.cwd(), "DESIGN.md"), "utf8");
const icon = readFileSync(join(process.cwd(), "docs/design/icon.svg"), "utf8");

// Couleurs de base de la référence (les alphas sont libres : rgb(r g b / a)).
const REFERENCE_RGB = new Set([
  "232,236,245", // #E8ECF5 brume
  "175,192,244", // #AFC0F4 halo bleu
  "214,198,242", // #D6C6F2 halo lilas
  "188,226,236", // #BCE2EC halo aqua
  "27,32,51", // #1B2033 encre
  "83,90,114", // #535A72 encre secondaire
  "61,79,214", // #3D4FD6 indigo
  "43,58,168", // #2B3AA8 indigo profond
  "138,56,16", // #8A3810 braise
  "232,116,59", // #E8743B braise claire
  "38,48,92", // #26305C teinte des ombres
  "255,255,255", // blanc
]);

// Teintes de priorité : seules couleurs hors de la référence, entrées par DESIGN.md § 2 (décision d'Antoine du
// 2026-11-25). Base du fond pastel, puis encre, par niveau.
const PRIORITY_RGB = new Set([
  "236,71,100", // urgente, fond rouge (à 11 %)
  "127,31,49", // #7F1F31 urgente, encre
  "236,137,4", // haute, fond orangé (à 10 %)
  "102,62,6", // #663E06 haute, encre
  "236,210,25", // moyenne, fond jaune (à 17 %)
  "86,75,1", // #564B01 moyenne, encre
  "16,174,101", // basse, fond vert (à 10 %)
  "1,82,44", // #01522C basse, encre
]);

// Contenu (entre accolades) du bloc qui suit la première occurrence de `start`, accolades appariées.
function blockAfter(source: string, start: string, from = 0): string {
  const index = source.indexOf(start, from);
  if (index < 0) throw new Error(`bloc absent : ${start}`);
  const open = source.indexOf("{", index);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i);
  }
  throw new Error(`bloc non fermé : ${start}`);
}

const normalize = (block: string) =>
  block
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .trim();
const fingerprint = (block: string) =>
  createHash("sha256").update(normalize(block)).digest("hex").slice(0, 16);

// Thème clair : `:root` de base et variante ordinateur.
const lightRoot = blockAfter(css, "\n:root {");
const lightDesktop = blockAfter(
  css,
  ":root {",
  css.indexOf("@media (min-width: 1024px) {"),
);
// Thème sombre : bloc forcé, bloc système (identiques), et leurs variantes « transparence réduite ».
const darkForced = blockAfter(css, ':root[data-theme="dark"] {');
const darkSystem = blockAfter(
  css,
  ":root:not([data-theme]) {",
  css.indexOf("@media (prefers-color-scheme: dark) {"),
);
const reducedForced = blockAfter(
  css,
  ':root[data-theme="dark"] {',
  css.indexOf(
    "@media (prefers-reduced-transparency: reduce) {\n  :root[data-theme",
  ),
);
const reducedSystem = blockAfter(
  css,
  ":root:not([data-theme]) {",
  css.indexOf(
    "@media (prefers-reduced-transparency: reduce) and (prefers-color-scheme: dark)",
  ),
);

function tokenNames(block: string): string[] {
  return [...block.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map(
    ([, name]) => name,
  );
}

// Couleurs du thème sombre (DESIGN.md § 2 « Thème sombre ») : bases des rgb() et hex déclarés.
const DARK_RGB = new Set([
  "28,30,34", // #1C1E22 nuit (fond)
  "43,46,53", // #2B2E35 ardoise (cartes, verre)
  "58,62,71", // #3A3E47 ardoise haute (menus, élément actif)
  "176,181,190", // #B0B5BE brouillard (texte secondaire)
  "70,89,222", // #4659DE ciel (primaire)
  "51,68,187", // #3344BB ciel profond
  "174,188,255", // #AEBCFF ciel doux (liens, anneau)
  "232,185,60", // #E8B93C or
  "61,214,140", // #3DD68C jade
  "255,180,142", // #FFB48E ambre
  "255,122,133", // #FF7A85 corail
  "180,155,255", // #B49BFF violet
  "95,212,230", // #5FD4E6 cyan
  "44,61,140", // #2C3D8C halo bleu sombre
  "61,47,120", // #3D2F78 halo lilas sombre
  "35,85,99", // #235563 halo aqua sombre
  "10,11,14", // teinte d'ombre et de creux, sombre
  "255,191,202", // #FFBFCA urgente, encre claire
  "255,208,143", // #FFD08F haute, encre claire
  "245,230,127", // #F5E67F moyenne, encre claire
  "147,237,194", // #93EDC2 basse, encre claire
]);

// Tokens du `:root` clair que le sombre NE redéfinit PAS, un par un, avec la raison.
const DARK_EXEMPT = [
  // Palette claire brute : jamais lue par un composant, les tokens sémantiques la remplacent.
  "--mist",
  "--ink",
  "--ink-muted",
  "--indigo",
  "--indigo-deep",
  "--ember",
  "--ember-soft",
  "--white", // aussi texte sur primaire : même valeur dans les deux thèmes
  // Suivent les halos redéfinis.
  "--frost-from",
  "--frost-to",
  "--frost-rest",
  "--halo-layers",
  // Même valeur dans les deux thèmes (flou, saturation, rayon dans la fourchette 24 à 28 px).
  "--glass-blur",
  "--glass-saturate",
  "--tile-radius",
  // Mise en page et calques : sans couleur.
  "--space-grid",
  "--tile-tier",
  "--space-tile",
  "--space-today",
  "--space-page",
  "--safe-top",
  "--safe-right",
  "--safe-bottom",
  "--safe-left",
  "--page-top",
  "--tabbar-height",
  "--tabbar-offset",
  "--tabbar-reserve",
  "--header-height",
  "--detail-top",
  "--detail-right",
  "--field-clearance",
  "--toast-above-field",
  "--toast-above-field-lg",
  "--fab-reserve",
  "--fab-reserve-above-bar",
  "--toast-above-fab",
  "--toast-above-fab-bar",
  "--z-halo",
  "--z-content",
  "--z-sticky",
  "--z-lifted",
  "--z-header",
  "--z-tabbar",
  "--z-overlay",
  "--z-dialog",
  "--z-toast",
].sort();

function hexToRgb(hex: string): string {
  const value = hex.slice(1);
  const full =
    value.length === 3
      ? value
          .split("")
          .map((c) => c + c)
          .join("")
      : value.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)).join(",");
}

function declaredColors(source: string): string[] {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const hexes = [...withoutComments.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map(
    ([hex]) => hexToRgb(hex),
  );
  const rgbs = [
    ...withoutComments.matchAll(
      /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)[^)]*\)/g,
    ),
  ].map(([, r, g, b]) => `${r},${g},${b}`);
  return [...hexes, ...rgbs];
}

describe("charte dans globals.css", () => {
  it.each([
    "--background",
    "--foreground",
    "--primary",
    "--primary-foreground",
    "--muted-foreground",
    "--ring",
    "--destructive",
    "--link",
    "--glass-bg",
    "--glass-blur",
    "--glass-saturate",
    "--glass-border",
    "--shadow-glass",
    "--shadow-today",
    "--radius-tile",
    "--radius-bar",
    "--space-grid",
    "--font-sans",
    "--font-heading",
    "--text-display",
    "--text-eyebrow",
    "--text-page-title",
    "--halo-blue",
    "--halo-lilac",
    "--z-tabbar",
    "--on-primary-lead",
    "--scrim",
    "--color-scrim",
  ])("définit le token %s", (token) => {
    expect(css).toMatch(new RegExp(`${token}\\s*:`));
  });

  it("n'utilise aucune couleur hors de la référence validée, des teintes de priorité et du thème sombre", () => {
    const outside = declaredColors(css).filter(
      (rgb) =>
        !REFERENCE_RGB.has(rgb) && !PRIORITY_RGB.has(rgb) && !DARK_RGB.has(rgb),
    );
    expect(outside).toEqual([]);
  });

  it("les teintes de priorité ne servent qu'aux tokens priority-*, écrites comme dans DESIGN.md", () => {
    const declarations = [
      ...lightRoot.matchAll(
        /^\s*(--[a-z-]+):\s*((?:rgb\([^)]*\)|#[0-9a-fA-F]{6}));/gm,
      ),
    ].filter(([, , value]) => PRIORITY_RGB.has(declaredColors(value)[0]));

    expect(declarations.map(([, name]) => name)).toEqual(
      ["urgent", "high", "medium", "low"].flatMap((level) => [
        `--priority-${level}-bg`,
        `--priority-${level}-fg`,
      ]),
    );
    for (const [, name, value] of declarations) {
      expect(design.toLowerCase()).toContain(`${name.slice(2)}: "${value}"`);
    }
  });

  it("chaque teinte de priorité n'apparaît qu'une fois dans le :root clair : sa déclaration de token", () => {
    const uses = declaredColors(lightRoot).filter((rgb) =>
      PRIORITY_RGB.has(rgb),
    );

    // Ni dégradé, ni ombre, ni propriété ordinaire : les composants passent par les tokens.
    expect(uses).toHaveLength(PRIORITY_RGB.size);
    expect(new Set(uses).size).toBe(PRIORITY_RGB.size);
  });

  it("ne garde ni les neutres oklch du scaffold ni de valeurs sombres inventées", () => {
    expect(css).not.toMatch(/oklch\(/);
    expect(css).not.toMatch(/\.dark\s*\{/);
  });

  it("coupe les animations sous prefers-reduced-motion", () => {
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  });

  it("raccorde Inter et Space Grotesk, sans les polices du scaffold", () => {
    expect(layout).toMatch(/\bInter\b/);
    expect(layout).toMatch(/\bSpace_Grotesk\b/);
    expect(layout).not.toMatch(/Geist/);
    expect(css).not.toMatch(/raccourci:/);
  });

  it("la palette de DESIGN.md et celle de globals.css sont identiques", () => {
    const documented = [
      ...design.matchAll(/^\| `(--[a-z-]+)` \| `(#[0-9A-Fa-f]{6})` \|/gm),
    ].map(([, name, hex]) => [name, hex.toLowerCase()]);

    const implemented = documented.map(([name]) => [
      name,
      css
        .match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})`))?.[1]
        ?.toLowerCase(),
    ]);

    expect(documented).toHaveLength(11);
    expect(implemented).toEqual(documented);
  });

  it("les titres de page passent par le token text-page-title, sans taille Tailwind par défaut", () => {
    const titled = [
      "src/components/shell/PageHeader.tsx",
      "src/app/(auth)/login/page.tsx",
      "src/app/(auth)/reset-password/page.tsx",
      "src/app/error.tsx",
      "src/app/no-workspace/page.tsx",
    ].map((file) => [file, readFileSync(join(process.cwd(), file), "utf8")]);

    const offToken = titled
      .filter(([, source]) => !/<h1[^>]*text-page-title/.test(source))
      .map(([file]) => file);

    expect(offToken).toEqual([]);
  });

  it("le voile des fenêtres modales (scrim) est l'encre à 20 %, dans DESIGN.md comme dans globals.css", () => {
    const scrim = "rgb(27 32 51 / 0.2)";

    expect(design).toContain(`scrim: "${scrim}"`);
    expect(css).toMatch(/--scrim\s*:\s*rgb\(27 32 51 \/ 0\.2\)/);
  });

  it("la couleur de thème de la PWA est la brume de la charte", () => {
    const mist = css.match(/--mist\s*:\s*(#[0-9a-fA-F]{6})/)?.[1];
    expect(mist).toBeDefined();
    expect(THEME_COLOR.toLowerCase()).toBe(mist?.toLowerCase());
  });

  it("les couleurs de docs/design/icon.svg appartiennent à la palette", () => {
    const colors = declaredColors(icon.replace(/<!--[\s\S]*?-->/g, ""));

    const outside = colors.filter((rgb) => !REFERENCE_RGB.has(rgb));

    expect(colors.length).toBeGreaterThan(0);
    expect(outside).toEqual([]);
  });
});

describe("thème sombre dans globals.css", () => {
  it("le bloc :root clair n'a pas changé (empreinte figée : base et variante ordinateur)", () => {
    // Si une valeur claire change volontairement, recalculer ces deux empreintes dans le même commit.
    expect(fingerprint(lightRoot)).toBe("33a81140e9baaca5");
    expect(fingerprint(lightDesktop)).toBe("54b0ec2988304daa");
  });

  it("le sombre forcé et le sombre système portent un contenu identique", () => {
    expect(normalize(darkSystem)).toBe(normalize(darkForced));
    expect(normalize(reducedSystem)).toBe(normalize(reducedForced));
  });

  it("déclare color-scheme: dark", () => {
    expect(darkForced).toMatch(/color-scheme:\s*dark;/);
    expect(darkSystem).toMatch(/color-scheme:\s*dark;/);
  });

  it("chaque token du :root clair est redéfini en sombre ou explicitement exempté", () => {
    const light = new Set(tokenNames(lightRoot));
    const dark = new Set(tokenNames(darkForced));
    const missing = [...light].filter((name) => !dark.has(name)).sort();

    expect(missing).toEqual(DARK_EXEMPT);
  });

  it("n'exempte que des tokens qui existent dans le :root clair", () => {
    const light = new Set(tokenNames(lightRoot));
    expect(DARK_EXEMPT.filter((name) => !light.has(name))).toEqual([]);
  });

  it("la barre d'onglets : fond clair = le verre, fond sombre quasi opaque dans les deux blocs sombres, utilitaire dédié", () => {
    expect(lightRoot).not.toContain("--tabbar-bg");
    for (const block of [darkForced, darkSystem]) {
      const alpha = block.match(/--tabbar-bg:\s*rgb\([\d ]+\/\s*([\d.]+)\)/);
      expect(Number(alpha?.[1])).toBeGreaterThanOrEqual(0.92);
    }
    expect(css).toMatch(
      /@utility tabbar-glass \{\s*background-color:\s*var\(--tabbar-bg, var\(--glass-bg\)\);/,
    );
    expect(
      readFileSync(join(process.cwd(), "src/components/shell/TabBar.tsx"), "utf8"),
    ).toContain("tabbar-glass");
  });

  it("les cases de la tuile « Aujourd'hui » restent claires en sombre (color-scheme: light sur la case)", () => {
    expect(
      readFileSync(
        join(process.cwd(), "src/components/bento/TodayTaskRow.tsx"),
        "utf8",
      ),
    ).toContain("[color-scheme:light]");
  });

  it("la transparence réduite rend le verre sombre opaque et sans flou", () => {
    expect(reducedForced).toMatch(/--glass-bg:\s*var\(--slate\)/);
    expect(reducedForced).toMatch(/--glass-blur:\s*0px/);
  });

  it("le fond sombre n'est ni noir pur ni blanc, et la couleur de thème sombre est celui du fond", () => {
    expect(darkForced).toMatch(/--night:\s*#1c1e22;/);
    expect(darkForced).toMatch(/--background:\s*var\(--night\)/);
    expect(THEME_COLOR_DARK.toLowerCase()).toBe("#1c1e22");
  });

  it("le sombre ne touche ni à la tuile « Aujourd'hui » seule pleine ni à une couleur de tuile : le primaire reste sur --primary", () => {
    expect(darkForced).toMatch(/--primary:\s*var\(--sky\)/);
    expect(darkForced).toMatch(/--primary-foreground:\s*var\(--white\)/);
    // Le verre reste translucide : une seule surface pleine, la tuile primaire.
    expect(darkForced).toMatch(/--glass-bg:\s*rgb\(43 46 53 \/ 0\.78\)/);
  });

  it("les couleurs sombres sont toutes documentées dans DESIGN.md", () => {
    const hexes = [...darkForced.matchAll(/#[0-9a-fA-F]{6}\b/g)].map(([hex]) =>
      hex.toUpperCase(),
    );

    expect(hexes.length).toBeGreaterThan(15);
    const undocumented = hexes.filter(
      (hex) => !design.toUpperCase().includes(hex),
    );
    expect(undocumented).toEqual([]);
  });

  it("les rgb() sombres (fonds, ombres) sont documentés par leur valeur exacte dans DESIGN.md", () => {
    const values = [...darkForced.matchAll(/rgb\([^)]*\)/g)].map(([v]) => v);

    expect(values.length).toBeGreaterThan(15);
    expect(values.filter((value) => !design.includes(value))).toEqual([]);
  });

  it("la variante dark: de Tailwind suit data-theme et le système", () => {
    const variant = blockAfter(css, "@custom-variant dark");
    expect(variant).toContain('[data-theme="dark"]');
    expect(variant).toContain("prefers-color-scheme: dark");
    expect(variant).toContain(":root:not([data-theme])");
  });
});

// Inter (calt) dessine « 3x0 » en « 3×0 » et « -> » en flèche : le texte saisi doit s'afficher tel quel.
// Coupé une fois sur <html>, hérité partout (preflight : `font: inherit` sur les champs) ; rien ne le rallume.
describe("contenu saisi affiché tel quel", () => {
  it("html coupe les alternatives contextuelles", () => {
    const html = css.match(/\n {2}html \{([^}]*)\}/)?.[1] ?? "";
    expect(html).toMatch(/font-variant-ligatures:\s*no-contextual;/);
  });

  it("aucune autre règle de globals.css ne réactive calt ni ne réinitialise les ligatures", () => {
    // `font-variant:` et `font:` sont des raccourcis qui remettent les ligatures à `normal` (calt rallumé).
    const rules =
      css.match(
        /font-feature-settings|font-variant(?:-ligatures)?\s*:|[^-]font\s*:/g,
      ) ?? [];

    expect(rules).toEqual(["font-variant-ligatures:"]);
  });

  it("aucun composant ne réactive calt par une classe arbitraire ou un style en ligne", () => {
    const pattern =
      /\[font-feature-settings|\[font-variant|\bfontFeatureSettings\b|\bfontVariant(?:Ligatures)?\b\s*:/;
    const files = readdirSync(join(process.cwd(), "src"), {
      recursive: true,
      encoding: "utf8",
    }).filter((file) => file.endsWith(".tsx") && !file.includes(".test."));

    const offenders = files.filter((file) =>
      pattern.test(readFileSync(join(process.cwd(), "src", file), "utf8")),
    );

    expect(files.length).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });

  it("DESIGN.md documente le réglage", () => {
    expect(design).toMatch(/no-contextual/);
  });
});
