// @vitest-environment node
import http from "node:http";
import https from "node:https";
import net from "node:net";

import { afterEach, describe, expect, it, vi } from "vitest";
import { encode } from "uqr";

import { ShoppingError } from "./errors";
import { renderShareQr } from "./share-qr";

const PREFIX = "data:image/svg+xml;charset=utf-8,";
// Lien de partage réel : hôte + /l/ + jeton base64url de 43 caractères (32 octets).
const TOKEN = "A".repeat(20) + "-_" + "b".repeat(21);
const LINK = `https://bemybrain.example.test/l/${TOKEN}`;

function svgOf(dataUrl: string): string {
  expect(dataUrl.startsWith(PREFIX)).toBe(true);
  return decodeURIComponent(dataUrl.slice(PREFIX.length));
}

/** Relit la matrice depuis le chemin du SVG (un carré `Mx,yh10v10h-10z` par module sombre). */
function matrixOf(svg: string): boolean[][] {
  const viewBox = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
  const cells = [...svg.matchAll(/M(\d+),(\d+)h10v10h-10z/g)];
  const side = Number(viewBox?.[1]) / 10;
  const matrix = Array.from({ length: side }, () =>
    Array.from({ length: side }, () => false),
  );
  for (const [, x, y] of cells) {
    const row = matrix[Number(y) / 10];
    if (row) row[Number(x) / 10] = true;
  }
  return matrix;
}

function crop(matrix: boolean[][], border: number): boolean[][] {
  return matrix
    .slice(border, matrix.length - border)
    .map((row) => row.slice(border, row.length - border));
}

/** Niveau de correction d'erreur lu dans les bits de format (ISO 18004, copie autour du motif haut gauche). */
function eccIndicatorOf(modules: boolean[][]): number {
  let bits = 0;
  for (let i = 0; i < 15; i++) {
    let on: boolean | undefined;
    if (i <= 5) on = modules[8]?.[i];
    else if (i === 6) on = modules[8]?.[7];
    else if (i === 7) on = modules[8]?.[8];
    else if (i === 8) on = modules[7]?.[8];
    else on = modules[14 - i]?.[8];
    if (on) bits |= 1 << i;
  }
  // Indicateur : L = 1, M = 0, Q = 3, H = 2 (deux bits de poids fort, après retrait du masque 0x5412).
  return (bits ^ 0x5412) >> 13;
}

afterEach(() => vi.restoreAllMocks());

describe("renderShareQr", () => {
  it("rend une URL data: SVG", () => {
    const out = renderShareQr(LINK);

    expect(out.startsWith(PREFIX)).toBe(true);
    expect(svgOf(out).startsWith("<svg ")).toBe(true);
  });

  it("le SVG encode exactement l'URL donnée (matrice relue = matrice de la bibliothèque)", () => {
    const svg = svgOf(renderShareQr(LINK));
    const reference = encode(LINK, { ecc: "M", border: 0 }).data;

    expect(crop(matrixOf(svg), 4)).toEqual(reference);
  });

  it("deux URL différentes donnent deux matrices différentes", () => {
    const other = svgOf(renderShareQr(LINK.replace("AAAA", "AAAB")));

    expect(crop(matrixOf(other), 4)).not.toEqual(
      crop(matrixOf(svgOf(renderShareQr(LINK))), 4),
    );
  });

  it("correction d'erreur au moins M (indicateur lu dans les bits de format)", () => {
    const modules = crop(matrixOf(svgOf(renderShareQr(LINK))), 4);

    // 0 = M, 3 = Q, 2 = H ; 1 = L est refusé.
    expect([0, 3, 2]).toContain(eccIndicatorOf(modules));
  });

  it("garde une zone calme de 4 modules et un fond blanc opaque", () => {
    const svg = svgOf(renderShareQr(LINK));
    const matrix = matrixOf(svg);

    expect(matrix.slice(0, 4).flat().includes(true)).toBe(false);
    expect(svg).toContain('fill="white"');
  });

  it("n'interprète rien comme du HTML : data: encodé, l'URL n'est pas dans le SVG", () => {
    const out = renderShareQr(`${LINK}?x=<script>"'&`);
    const svg = svgOf(out);

    expect(out).not.toMatch(/[<>"\s]/);
    expect(svg).not.toContain(TOKEN);
    expect(svg).not.toContain("script");
    expect(svg).not.toContain("bemybrain");
    expect(svg).not.toMatch(/<(?!\/?(?:svg|rect|path)[ />])/);
    expect(svg).not.toMatch(/\bhref\b|<script|<style|on\w+=/i);
  });

  it("aucune requête réseau sortante", () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("réseau interdit"));
    const spies = [
      vi.spyOn(http, "request"),
      vi.spyOn(http, "get"),
      vi.spyOn(https, "request"),
      vi.spyOn(https, "get"),
      vi.spyOn(net, "connect"),
      vi.spyOn(net, "createConnection"),
    ];

    renderShareQr(LINK);

    expect(fetchSpy).not.toHaveBeenCalled();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("un lien /l/<43 caractères> tient, même avec un hôte de 200 caractères", () => {
    const longHost = `https://${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.test/l/${TOKEN}`;

    expect(() => renderShareQr(longHost)).not.toThrow();
  });

  it.each([
    ["trop longue", `https://x.test/l/${"a".repeat(5000)}`],
    ["vide", ""],
    ["pas une chaîne", 42],
    ["undefined", undefined],
    ["UTF-8 qui dépasse la capacité", "€".repeat(1000)],
  ])(
    "URL %s : ShoppingError invalid_params, jamais d'exception brute",
    (_n, value) => {
      let error: unknown;
      try {
        renderShareQr(value as string);
      } catch (e) {
        error = e;
      }

      expect(error).toBeInstanceOf(ShoppingError);
      expect((error as ShoppingError).code).toBe("invalid_params");
    },
  );
});
