import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Contrastes WCAG AA dans les DEUX thèmes (DESIGN.md § 2), lus dans globals.css : texte 4,5:1, grand texte,
// icônes et éléments d'interface 3:1. Pire cas : chaque surface est posée sur le fond nu ET sur le cœur de
// chaque halo (alphas du clair mobile et ordinateur, couleurs du thème testé), verre à chacune de ses opacités.
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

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

const lightRoot = blockAfter(css, "\n:root {");
const lightDesktop = blockAfter(
  css,
  ":root {",
  css.indexOf("@media (min-width: 1024px) {"),
);
const darkBlock = blockAfter(css, ':root[data-theme="dark"] {');

type Rgb = [number, number, number];
type Rgba = { rgb: Rgb; alpha: number };

const THEMES = {
  clair: { blocks: [lightRoot], glassBlocks: [lightRoot, lightDesktop] },
  sombre: { blocks: [darkBlock, lightRoot], glassBlocks: [darkBlock] },
} as const;

function makeTheme(name: keyof typeof THEMES) {
  const { blocks, glassBlocks } = THEMES[name];
  const raw = (token: string, from: readonly string[] = blocks): string => {
    for (const block of from) {
      const value = block.match(
        new RegExp(`\\n\\s*--${token}:\\s*([^;]+);`),
      )?.[1];
      if (value === undefined) continue;
      const ref = value.match(/^var\(--([a-z0-9-]+)\)$/)?.[1];
      return ref === undefined ? value.trim() : raw(ref);
    }
    throw new Error(`--${token} introuvable (${name})`);
  };
  const parse = (value: string, token: string): Rgba => {
    const hex = value.match(/^#([0-9a-f]{6})$/i)?.[1];
    if (hex !== undefined) {
      return {
        rgb: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb,
        alpha: 1,
      };
    }
    const m = value.match(/^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/);
    if (m === null) throw new Error(`--${token} : format inattendu`);
    return {
      rgb: [Number(m[1]), Number(m[2]), Number(m[3])],
      alpha: m[4] === undefined ? 1 : Number(m[4]),
    };
  };
  const color = (token: string) => parse(raw(token), token);
  // Valeurs de verre à chaque palier (le clair en a deux : 58 % mobile, 56 % ordinateur).
  const glasses = glassBlocks.map((block) =>
    parse(raw("glass-bg", [block, ...blocks]), "glass-bg"),
  );
  // Alphas des halos (clair mobile et ordinateur) ; couleurs du thème testé.
  const halos: Rgba[] = [];
  for (const block of [lightRoot, lightDesktop]) {
    for (const m of block.matchAll(
      /color-mix\(\s*in srgb,\s*var\(--(halo-[a-z]+)\) (\d+)%/g,
    )) {
      halos.push({ rgb: color(m[1]).rgb, alpha: Number(m[2]) / 100 });
    }
  }
  return { color, glasses, halos };
}

const over = (top: Rgba, under: Rgb): Rgb =>
  top.rgb.map((c, i) =>
    Math.round(c * top.alpha + under[i] * (1 - top.alpha)),
  ) as Rgb;

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const UI = 3;

describe.each(Object.keys(THEMES) as (keyof typeof THEMES)[])(
  "contrastes WCAG AA, thème %s",
  (name) => {
    const { color, glasses, halos } = makeTheme(name);
    const background = color("background").rgb;
    const backdrops: Rgb[] = [
      background,
      ...halos.map((halo) => over(halo, background)),
    ];
    const haloCores = backdrops.slice(1);

    // Surfaces opaques posées sur un fond donné.
    const glassOn = (backdrop: Rgb) =>
      glasses.map((glass) => over(glass, backdrop));
    const rowOn = (backdrop: Rgb) =>
      glassOn(backdrop).map((glass) => over(color("row-bg"), glass));
    const popover = color("popover").rgb;
    const pillTrackOn = (backdrop: Rgb) => over(color("pill-track"), backdrop);

    const surfaces = () => {
      const out: Record<string, Rgb> = {};
      const sources = [...haloCores, background];
      sources.forEach((backdrop, i) => {
        glassOn(backdrop).forEach((s, j) => (out[`verre ${i}.${j}`] = s));
        rowOn(backdrop).forEach((s, j) => (out[`row ${i}.${j}`] = s));
        // Creux posé sur du verre (en-tête, barre latérale) ou sur le fond nu ; jamais sur un halo sans verre.
        glassOn(backdrop).forEach(
          (g, j) => (out[`pill-track sur verre ${i}.${j}`] = pillTrackOn(g)),
        );
      });
      out.popover = popover;
      return out;
    };
    const all = surfaces();

    const min = (fg: Rgb, bgs: Record<string, Rgb> | Rgb[]) =>
      Math.min(...Object.values(bgs).map((bg) => contrast(fg, bg)));

    it.each([
      ["foreground (texte principal)", "foreground"],
      ["card-foreground", "card-foreground"],
      ["popover-foreground", "popover-foreground"],
      ["link", "link"],
      ["destructive (erreur, retard)", "destructive"],
    ])("%s : 4,5:1 sur verre, ligne, menu, creux et fond nu", (_n, token) => {
      const fg = color(token).rgb;
      // Fond nu : blanc/encre/lien/braise doivent y tenir aussi.
      expect(min(fg, all)).toBeGreaterThanOrEqual(TEXT);
      expect(min(fg, backdrops)).toBeGreaterThanOrEqual(TEXT);
    });

    it("muted-foreground (texte secondaire) : 4,5:1 sur verre, ligne, menu et creux, cœur du halo compris", () => {
      // Sans verre sur le cœur du halo, c'est interdit en clair (DESIGN.md § 2) : seules les surfaces sont testées.
      expect(min(color("muted-foreground").rgb, all)).toBeGreaterThanOrEqual(
        TEXT,
      );
    });

    it("primary-foreground, on-primary-muted et on-primary-lead : 4,5:1 sur le primaire", () => {
      const primary = color("primary").rgb;
      const white = color("primary-foreground");
      expect(contrast(white.rgb, primary)).toBeGreaterThanOrEqual(TEXT);
      for (const token of ["on-primary-muted", "on-primary-lead"]) {
        const text = over(color(token), primary);
        expect(contrast(text, primary)).toBeGreaterThanOrEqual(TEXT);
      }
      // Libellé blanc sur les pastilles de chiffres de la tuile pleine.
      const pill = over(color("on-primary-surface"), primary);
      expect(contrast(white.rgb, pill)).toBeGreaterThanOrEqual(TEXT);
    });

    it("primary-hover : le texte blanc reste à 4,5:1", () => {
      expect(
        contrast(color("primary-foreground").rgb, color("primary-hover").rgb),
      ).toBeGreaterThanOrEqual(TEXT);
    });

    it("ring-on-primary : 3:1 sur le primaire", () => {
      expect(
        contrast(color("ring-on-primary").rgb, color("primary").rgb),
      ).toBeGreaterThanOrEqual(UI);
    });

    it.each([
      ["input (bordure des champs)", "input"],
      ["ring (anneau de focus)", "ring"],
    ])("%s : 3:1 sur verre, ligne, menu, creux et fond nu", (_n, token) => {
      const fg = color(token).rgb;
      expect(min(fg, all)).toBeGreaterThanOrEqual(UI);
      expect(min(fg, backdrops)).toBeGreaterThanOrEqual(UI);
    });

    it.each(["neutral", "warm", "indigo"])(
      "chip %s : 4,5:1 sur sa teinte, posée sur ligne ou menu",
      (kind) => {
        const bg = color(`chip-${kind}-bg`);
        const fg = color(`chip-${kind}-fg`).rgb;
        const hosts: Record<string, Rgb> = { popover };
        [...haloCores, background].forEach((b, i) =>
          rowOn(b).forEach((s, j) => (hosts[`row ${i}.${j}`] = s)),
        );
        const composed = Object.fromEntries(
          Object.entries(hosts).map(([k, host]) => [k, over(bg, host)]),
        );
        expect(min(fg, composed)).toBeGreaterThanOrEqual(TEXT);
      },
    );

    it.each(["urgent", "high", "medium", "low"])(
      "priorité %s : encre à 4,5:1 sur son fond composé, sur carte, ligne et creux",
      (level) => {
        const bg = color(`priority-${level}-bg`);
        const fg = color(`priority-${level}-fg`).rgb;
        // Colonne creusée du tableau : au pire, le creux directement sur le cœur du halo (DESIGN.md § 2).
        const hosts = { ...all };
        backdrops.forEach((b, i) => (hosts[`creux nu ${i}`] = pillTrackOn(b)));
        const composed = Object.fromEntries(
          Object.entries(hosts).map(([k, host]) => [k, over(bg, host)]),
        );
        expect(min(fg, composed)).toBeGreaterThanOrEqual(TEXT);
      },
    );
  },
);
