import "server-only";

import { lookup as dnsLookup } from "node:dns/promises";
import { request, type RequestOptions } from "node:https";

import { cleanText } from "@/modules/core/clean-text";

import { checkImageUrl } from "./image-url";
import { classifyHost, isAllowedAddress } from "./ip-guard";
import { LINK_MAX, TITLE_MAX, parseLink } from "./schemas";
import { cleanProductTitle } from "./title-clean";

// Aperçu d'un lien (tâche 41, SSRF) : titre et image lus dans les balises <meta> d'une page distante.
// Module Node seulement (node:https, node:dns). Aucune erreur détaillée, rien n'est journalisé.
//
// Choix de connexion : `https.request` avec l'option `lookup` qui rend EXACTEMENT l'adresse déjà vérifiée par
// `isAllowedAddress` : aucune seconde résolution (anti DNS rebinding), SNI et en-tête Host restent le nom
// d'hôte, et le certificat est validé contre ce nom (rejectUnauthorized jamais touché). Hôte en IP littérale :
// connexion directe à cette IP, sans SNI (Node n'en pose pas pour une IP).

const TOTAL_TIMEOUT_MS = 4000;
const MAX_REDIRECTS = 3;
const MAX_BYTES = 512 * 1024;
const MAX_TAG_CHARS = 4000;
const MAX_TAGS = 2000;
const USER_AGENT = "BeMyBrain-LinkPreview/1.0";

export type LinkPreview =
  { ok: true; title: string | null; imageUrl: string | null } | { ok: false };

/** Cible de connexion d'une adresse vérifiée. Réservé aux tests : jamais atteignable par une entrée. */
export type ConnectTarget = { host: string; port: number; ca?: string };

export type LinkPreviewDeps = {
  /** Toutes les adresses (A et AAAA) d'un nom ; reçoit le nom avec un point final. */
  resolve?: (hostname: string) => Promise<string[]>;
  /** ATTENTION, test seulement : ne jamais passer `connect` hors des tests (verrou : architecture.test.ts). Cible réellement jointe pour l'adresse vérifiée (serveur local, CA de test). */
  connect?: (verifiedIp: string) => ConnectTarget;
};

const FAIL: LinkPreview = { ok: false };

class Refused extends Error {}

async function defaultResolve(hostname: string): Promise<string[]> {
  const found = await dnsLookup(hostname, { all: true, verbatim: true });
  return found.map((a) => a.address);
}

function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((ok, ko) => {
    if (signal.aborted) return ko(new Refused());
    const onAbort = () => ko(new Refused());
    signal.addEventListener("abort", onAbort, { once: true });
    promise
      .then(ok, ko)
      .finally(() => signal.removeEventListener("abort", onAbort));
  });
}

type Hop = {
  url: URL;
  host: { kind: "ip"; ip: string } | { kind: "name"; name: string };
};

// Même contrôle pour l'URL de départ et pour chaque saut : https, ≤ 2048, sans identifiants (parseLink),
// port 443, hôte trié par classifyHost sur `url.hostname`.
function checkUrl(href: string): Hop {
  const url = new URL(parseLink(href));
  if (url.port !== "") throw new Refused();
  const host = classifyHost(url.hostname);
  if (host.kind === "refused") throw new Refused();
  return { url, host };
}

async function verifiedAddresses(
  hop: Hop,
  signal: AbortSignal,
  deps: LinkPreviewDeps,
): Promise<string[]> {
  if (hop.host.kind === "ip") {
    if (!isAllowedAddress(hop.host.ip)) throw new Refused();
    return [hop.host.ip];
  }
  // Point final : le résolveur n'ajoute aucun domaine de recherche.
  const name = `${hop.host.name}.`;
  const found = await withAbort(
    Promise.resolve().then(() => (deps.resolve ?? defaultResolve)(name)),
    signal,
  );
  if (found.length === 0 || !found.every(isAllowedAddress)) throw new Refused();
  return found;
}

type Outcome = { redirect: string } | { html: string };

function fetchOnce(
  hop: Hop,
  ip: string,
  signal: AbortSignal,
  deps: LinkPreviewDeps,
): Promise<Outcome> {
  const target: ConnectTarget = deps.connect?.(ip) ?? { host: ip, port: 443 };
  const options: RequestOptions = {
    method: "GET",
    // Nom : `host` reste le nom (SNI, certificat) et `lookup` rend l'adresse vérifiée. IP : connexion directe.
    host: hop.host.kind === "name" ? hop.host.name : target.host,
    port: target.port,
    path: `${hop.url.pathname}${hop.url.search}`,
    agent: false,
    // Explicite : certificat toujours validé contre le nom (verrou : architecture.test.ts).
    rejectUnauthorized: true,
    signal,
    ca: target.ca,
    headers: {
      Host: hop.host.kind === "name" ? hop.host.name : hop.url.hostname,
      "User-Agent": USER_AGENT,
      Accept: "text/html",
      "Accept-Encoding": "identity",
      Connection: "close",
    },
    lookup: (_name, opts, cb) => {
      const family = target.host.includes(":") ? 6 : 4;
      if ((opts as { all?: boolean }).all) {
        (
          cb as unknown as (
            e: null,
            a: { address: string; family: number }[],
          ) => void
        )(null, [{ address: target.host, family }]);
      } else {
        cb(null, target.host, family);
      }
    },
  };

  return new Promise<Outcome>((ok, ko) => {
    const req = request(options, (res) => {
      const status = res.statusCode ?? 0;
      const refuse = () => {
        res.destroy();
        req.destroy();
        ko(new Refused());
      };
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = res.headers.location;
        if (
          typeof location !== "string" ||
          location === "" ||
          location.length > LINK_MAX
        ) {
          return refuse();
        }
        res.destroy();
        req.destroy();
        return ok({ redirect: location });
      }
      const type = String(res.headers["content-type"] ?? "")
        .trim()
        .toLowerCase();
      if (status < 200 || status > 299 || !/^text\/html(?:\s*;|$)/.test(type)) {
        return refuse();
      }

      const chunks: Buffer[] = [];
      let total = 0;
      let tail = "";
      let done = false;
      const finish = (found: boolean) => {
        if (done) return;
        done = true;
        res.destroy();
        req.destroy();
        if (!found) return ko(new Refused());
        ok({ html: Buffer.concat(chunks).toString("utf8") });
      };
      res.on("data", (chunk: Buffer) => {
        if (done) return;
        chunks.push(chunk);
        total += chunk.length;
        // `</head` cherché sur les octets (latin1), avec le recouvrement du morceau précédent.
        const window = tail + chunk.toString("latin1");
        const at = window.search(/<\/head/i);
        // Position de `</head` dans la page entière : au-delà de 512 Kio, refus.
        if (at !== -1) {
          return finish(total - chunk.length - tail.length + at < MAX_BYTES);
        }
        tail = window.slice(-5);
        // Fin de l'en-tête jamais vue dans les 512 Kio : refus (pas d'aperçu partiel).
        if (total >= MAX_BYTES) finish(false);
      });
      // Fin du flux sans </head> : page courte lue en entier (déjà bornée à 512 Kio).
      res.on("end", () => finish(true));
      res.on("error", () => finish(false));
      res.on("aborted", () => finish(false));
    });
    req.on("error", () => ko(new Refused()));
    req.end();
  });
}

async function fetchHop(
  hop: Hop,
  signal: AbortSignal,
  deps: LinkPreviewDeps,
): Promise<Outcome> {
  const addresses = await verifiedAddresses(hop, signal, deps);
  let last: unknown = new Refused();
  // Seules des adresses déjà vérifiées sont essayées, dans l'ordre (IPv6 injoignable : on passe à la suivante).
  for (const ip of addresses) {
    try {
      return await fetchOnce(hop, ip, signal, deps);
    } catch (error) {
      last = error;
      if (signal.aborted) break;
    }
  }
  throw last;
}

// --- Lecture des balises <meta> -------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = {
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  nbsp: "\u00A0",
  eacute: "é",
  Eacute: "É",
  egrave: "è",
  Egrave: "È",
  ecirc: "ê",
  agrave: "à",
  acirc: "â",
  ccedil: "ç",
  Ccedil: "Ç",
  ocirc: "ô",
  ucirc: "û",
  icirc: "î",
  rsquo: "\u2019",
  lsquo: "\u2018",
  rdquo: "\u201D",
  ldquo: "\u201C",
  hellip: "…",
  ndash: "–",
  mdash: "—",
  euro: "€",
  copy: "©",
  reg: "®",
  trade: "™",
};

// Une seule passe : « &amp;lt; » devient « &lt; », jamais « < ». Numériques : plage contrôlée (ni 0, ni
// substitut, ni au-delà de U+10FFFF), sinon l'entité reste telle quelle. Les Cc/Cf obtenus sont refusés
// ensuite par cleanText (titre) ou par parseLink (image).
const decodeEntities = (text: string) =>
  text.replace(
    /&(#[0-9]{1,8}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,8});/gi,
    (whole, body: string) => {
      if (body[0] !== "#") {
        return Object.hasOwn(ENTITIES, body) ? ENTITIES[body] : whole;
      }
      const code =
        body[1] === "x" || body[1] === "X"
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        return whole;
      }
      return String.fromCodePoint(code);
    },
  );

type Attrs = Map<string, string>;

// Lit les attributs d'une balise, de `from` à `>` (hors guillemets) ; `<` hors guillemets = balise cassée.
// Rend les attributs et la position où reprendre la lecture ; jamais plus de MAX_TAG_CHARS lus, et la
// reprise se fait là où la lecture s'est arrêtée : coût linéaire sur toute la page, même hostile.
function readTag(
  html: string,
  from: number,
): { attrs: Attrs | null; next: number } {
  const attrs: Attrs = new Map();
  const limit = Math.min(html.length, from + MAX_TAG_CHARS);
  let i = from;
  while (i < limit) {
    const c = html[i];
    if (c === ">") return { attrs, next: i + 1 };
    if (c === "<") return { attrs: null, next: i };
    if (/[\s/]/.test(c)) {
      i++;
      continue;
    }
    let j = i;
    while (j < limit && !/[\s/>=<]/.test(html[j])) j++;
    if (j === i) {
      i++;
      continue;
    }
    const name = html.slice(i, j).toLowerCase();
    i = j;
    while (i < limit && /\s/.test(html[i])) i++;
    let value = "";
    if (html[i] === "=") {
      i++;
      while (i < limit && /\s/.test(html[i])) i++;
      const q = html[i];
      if (q === '"' || q === "'") {
        const end = html.indexOf(q, i + 1);
        if (end === -1 || end >= limit) return { attrs: null, next: limit };
        value = html.slice(i + 1, end);
        i = end + 1;
      } else {
        let k = i;
        while (k < limit && !/[\s>]/.test(html[k])) k++;
        value = html.slice(i, k);
        i = k;
      }
    }
    if (!attrs.has(name)) attrs.set(name, value);
  }
  return { attrs: null, next: Math.max(limit, from + 1) };
}

const META_TAG = /<meta/gi;

/** Titre et image (bruts, entités décodées, non vérifiés) des <meta> du début de la page. */
export function extractPreviewMeta(html: string): {
  title: string | null;
  image: string | null;
} {
  const { title, image } = scanMeta(html);
  return { title, image };
}

function scanMeta(html: string): {
  title: string | null;
  image: string | null;
  siteName: string | null;
} {
  // Recherche insensible à la casse sur l'original : toLowerCase() peut allonger la chaîne (« İ ») et
  // décaler les indices.
  const headEnd = html.search(/<\/head/i);
  const head = headEnd === -1 ? html : html.slice(0, headEnd);
  let title: string | null = null;
  let og: string | null = null;
  let twitter: string | null = null;
  let siteName: string | null = null;
  let i = 0;
  let tags = 0;
  while (tags < MAX_TAGS) {
    META_TAG.lastIndex = i;
    const found = META_TAG.exec(head);
    if (!found) break;
    const start = found.index;
    const after = head[start + 5];
    if (after !== undefined && !/[\s/>]/.test(after)) {
      i = start + 5;
      continue;
    }
    tags++;
    const { attrs, next } = readTag(head, start + 5);
    i = Math.max(next, start + 5);
    if (!attrs) continue;
    const key = (attrs.get("property") ?? attrs.get("name") ?? "")
      .trim()
      .toLowerCase();
    const content = attrs.get("content");
    if (content === undefined) continue;
    if (key === "og:title" && title === null) title = decodeEntities(content);
    else if (key === "og:image" && og === null) og = decodeEntities(content);
    else if (key === "twitter:image" && twitter === null)
      twitter = decodeEntities(content);
    else if (key === "og:site_name" && siteName === null)
      siteName = decodeEntities(content);
  }
  return { title, image: og ?? twitter, siteName };
}

// --- Titre du produit : JSON-LD, puis og:title, puis <title> ----------------------------------------------------
// Entrée hostile : tout est borné (5 blocs, 100 000 caractères chacun, 500 nœuds, profondeur 6) ; le JSON est
// analysé par JSON.parse seul, jamais évalué. Le résultat passe ensuite par previewTitle (cleanText, 120).

// Balise bornée à 300 caractères : une balise sans `>` ne coûte jamais plus que cela par départ (pas de quadratique).
const LD_SCRIPT = /<script\b[^>]{0,300}>/gi;
const LD_MAX_BLOCKS = 5;
const LD_MAX_CHARS = 100_000;
const LD_MAX_NODES = 500;
const LD_MAX_DEPTH = 6;

function isProductType(type: unknown): boolean {
  const is = (t: unknown) =>
    typeof t === "string" && /(?:^|[/#])Product$/.test(t);
  return Array.isArray(type) ? type.some(is) : is(type);
}

function productNameFromLd(
  value: unknown,
  budget: { n: number },
  depth = 0,
): string | null {
  if (depth > LD_MAX_DEPTH || budget.n++ > LD_MAX_NODES) return null;
  if (Array.isArray(value)) {
    for (const v of value) {
      if (budget.n > LD_MAX_NODES) return null;
      const found = productNameFromLd(v, budget, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const node = value as Record<string, unknown>;
  if (isProductType(node["@type"])) {
    const name = node.name;
    if (typeof name === "string" && name.trim() !== "") return name;
  }
  for (const key of ["@graph", "mainEntity", "itemListElement", "item"]) {
    if (key in node) {
      const found = productNameFromLd(node[key], budget, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function jsonLdProductName(head: string): string | null {
  LD_SCRIPT.lastIndex = 0;
  let blocks = 0;
  let tags = 0;
  let match: RegExpExecArray | null;
  while (
    blocks < LD_MAX_BLOCKS &&
    tags++ < MAX_TAGS &&
    (match = LD_SCRIPT.exec(head))
  ) {
    if (!/type\s*=\s*["']?application\/ld\+json/i.test(match[0])) continue;
    blocks++;
    const from = match.index + match[0].length;
    const end = head.slice(from, from + LD_MAX_CHARS + 20).search(/<\/script/i);
    if (end === -1 || end > LD_MAX_CHARS) continue;
    try {
      const name = productNameFromLd(JSON.parse(head.slice(from, from + end)), {
        n: 0,
      });
      if (name) return decodeEntities(name);
    } catch {
      // JSON invalide : bloc ignoré.
    }
    LD_SCRIPT.lastIndex = from + end;
  }
  return null;
}

/** Titre nettoyé du produit : name du Product en JSON-LD, sinon og:title, sinon <title>. */
export function extractProductTitle(
  html: string,
  pageHost = "",
): string | null {
  const headEnd = html.search(/<\/head/i);
  const head = headEnd === -1 ? html : html.slice(0, headEnd);
  const { title: og, siteName } = scanMeta(html);
  const titleTag = /<title\b[^>]{0,300}>([^<]{0,500})/i.exec(head);
  const ld = jsonLdProductName(head);
  const fallback = og ?? (titleTag ? decodeEntities(titleTag[1]) : null);
  const raw = (ld ?? fallback)?.slice(0, 2000) ?? null;
  if (raw === null) return null;
  // Nom de domaine sans extension (« www.amazon.fr » → « amazon »).
  const label = pageHost.replace(/^www\./i, "").split(".")[0];
  // Le name du Product est déjà propre : seul le nom du site est retiré (`structured`).
  return cleanProductTitle(raw, [siteName, label], { structured: ld !== null });
}

function previewTitle(raw: string | null): string | null {
  if (raw === null) return null;
  try {
    const clean = cleanText(raw.slice(0, 2000), {
      max: 2000,
      invalid: () => new Refused(),
      tooLong: () => new Refused(),
    });
    // Coupe à 120 caractères (points de code, comme char_length) sans casser un caractère composé.
    let out = "";
    let count = 0;
    for (const { segment } of new Intl.Segmenter("fr", {
      granularity: "grapheme",
    }).segment(clean)) {
      const size = [...segment].length;
      if (count + size > TITLE_MAX) break;
      out += segment;
      count += size;
    }
    out = out.trim();
    return out === "" ? null : out;
  } catch {
    return null;
  }
}

// URL d'image : https, ≤ 2048, sans identifiants (parseLink), hôte revérifié (IP privée, localhost, formes
// trompeuses). L'hôte d'un nom n'est pas résolu ici : l'image est chargée par le navigateur (CSP, tâche 44).
function cleanImage(raw: string | null, base: string): string | null {
  if (raw === null) return null;
  try {
    return checkImageUrl(new URL(raw.trim(), base).href);
  } catch {
    return null;
  }
}

export async function fetchLinkPreview(
  rawUrl: string,
  deps: LinkPreviewDeps = {},
): Promise<LinkPreview> {
  const controller = new AbortController();
  // Un seul délai pour tout : résolutions, connexions, lectures et redirections.
  const timer = setTimeout(() => controller.abort(), TOTAL_TIMEOUT_MS);
  try {
    let hop = checkUrl(rawUrl);
    for (let redirects = 0; ; redirects++) {
      const outcome = await fetchHop(hop, controller.signal, deps);
      if ("html" in outcome) {
        const meta = extractPreviewMeta(outcome.html);
        return {
          ok: true,
          title: previewTitle(
            extractProductTitle(outcome.html, hop.url.hostname),
          ),
          imageUrl: cleanImage(meta.image, hop.url.href),
        };
      }
      if (redirects >= MAX_REDIRECTS) return FAIL;
      hop = checkUrl(new URL(outcome.redirect, hop.url).href);
    }
  } catch {
    return FAIL;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
