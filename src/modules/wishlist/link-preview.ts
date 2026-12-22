import "server-only";

import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request, type RequestOptions } from "node:https";

import { cleanText } from "@/modules/core/clean-text";

import { checkImageUrl } from "./image-url";
import { classifyHost, isAllowedAddress } from "./ip-guard";
import { LINK_MAX, TITLE_MAX, parseLink } from "./schemas";
import {
  isMarketplaceHost,
  parsePreviewPrice,
  pickBrand,
  pickCategory,
  pickOffersPrice,
  previewBrand,
  type ProductPick,
} from "./product-fields";
import { cleanProductTitle } from "./title-clean";

// Aperçu d'un lien (tâche 41, SSRF) : titre et image lus dans les balises <meta> d'une page distante.
// Module Node seulement (node:https, node:dns). Aucune erreur détaillée, rien n'est journalisé : codes fixes.
//
// En-têtes : ceux d'un navigateur (Safari macOS), sans cookie. Choix d'Antoine du 14/12 (BRAIN-106, spec), qui
// remplace le piège du 30/11 « ne pas usurper un navigateur » : beaucoup de sites refusent un User-Agent de robot.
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
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

/**
 * Raison d'un aperçu en échec : code FIXE, jamais l'URL, l'hôte, l'adresse ni le contenu de la page (le journal
 * de l'action en dépend, règle Sentry). `blocked` : 401, 403, 429 ou 503 (page de contrôle anti-robot, comme
 * Amazon).
 */
export type PreviewFailure =
  | "url_refused"
  | "dns"
  | "redirect"
  | "blocked"
  | "status"
  | "not_html"
  | "too_large"
  | "timeout"
  | "refused"
  | "reset"
  | "unreachable"
  | "tls"
  | "bot_page"
  | "network";

/** Pourquoi un aperçu réussi n'a pas d'image : aucune balise lisible, ou toutes refusées par les vérifications. */
export type ImageIssue = "absent" | "refused";

export type LinkPreview =
  | {
      ok: true;
      title: string | null;
      imageUrl: string | null;
      imageIssue?: ImageIssue;
      /** Prix en euro, en centimes (JSON-LD, puis product:price:*, puis og:price:*). */
      priceCents: number | null;
      /** Marque : JSON-LD, sinon og:site_name hors places de marché. */
      brand: string | null;
      /** Product.category nettoyée (indice de classement, jamais une clé de catégorie). */
      categoryHint: string | null;
    }
  | {
      ok: false;
      reason: PreviewFailure;
      /** Statut HTTP (entier 100-599) d'un échec `blocked` ou `status`. */
      status?: number;
    };

/** Cible de connexion d'une adresse vérifiée. Réservé aux tests : jamais atteignable par une entrée. */
export type ConnectTarget = { host: string; port: number; ca?: string };

export type LinkPreviewDeps = {
  /** Toutes les adresses (A et AAAA) d'un nom ; reçoit le nom avec un point final. */
  resolve?: (hostname: string) => Promise<string[]>;
  /** ATTENTION, test seulement : ne jamais passer `connect` hors des tests (verrou : architecture.test.ts). Cible réellement jointe pour l'adresse vérifiée (serveur local, CA de test). */
  connect?: (verifiedIp: string) => ConnectTarget;
};

class Refused extends Error {
  constructor(
    readonly reason: PreviewFailure = "network",
    readonly status?: number,
  ) {
    super("refused");
  }
}

const TLS_CODE =
  /^(?:ERR_TLS_|ERR_SSL_|CERT_|UNABLE_TO_|DEPTH_ZERO_|SELF_SIGNED_)/;

/** Classe une erreur réseau par son `code` seulement, jamais par son message. Signal aborté : « timeout ». */
export function classifyNetworkError(
  error: unknown,
  aborted: boolean,
): PreviewFailure {
  if (aborted) return "timeout";
  const code =
    typeof error === "object" && error !== null
      ? (error as { code?: unknown }).code
      : undefined;
  if (typeof code !== "string") return "network";
  if (code === "ECONNREFUSED") return "refused";
  if (code === "ECONNRESET" || code === "EPIPE") return "reset";
  if (
    code === "ENETUNREACH" ||
    code === "EHOSTUNREACH" ||
    code === "EADDRNOTAVAIL" ||
    code === "EAFNOSUPPORT"
  )
    return "unreachable";
  if (TLS_CODE.test(code) || code === "HOSTNAME_MISMATCH") return "tls";
  return "network";
}

const validStatus = (status: number): number | undefined =>
  Number.isInteger(status) && status >= 100 && status <= 599
    ? status
    : undefined;

// Marqueurs fixes d'une page de contrôle anti-robot. Dans tout le HTML : ceux qui n'existent que sur ces pages
// (jamais « captcha » seul : une vraie boutique charge reCAPTCHA). Dans le seul <title> : les titres de ces pages.
const BOT_MARKERS = [
  "cf-chl",
  "px-captcha",
  "_incapsula_",
  "captcha-delivery",
  "validatecaptcha",
];
const BOT_TITLES = [
  "robot check",
  "access denied",
  "just a moment",
  "attention required",
  "captcha",
];

function looksLikeBotPage(html: string): boolean {
  const lower = html.toLowerCase();
  if (BOT_MARKERS.some((m) => lower.includes(m))) return true;
  const title = /<title\b[^>]{0,300}>([^<]{0,500})/i.exec(html);
  const text = title ? title[1].toLowerCase() : "";
  return BOT_TITLES.some((m) => text.includes(m));
}

async function defaultResolve(hostname: string): Promise<string[]> {
  const found = await dnsLookup(hostname, { all: true, verbatim: true });
  return found.map((a) => a.address);
}

function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((ok, ko) => {
    if (signal.aborted) return ko(new Refused("timeout"));
    const onAbort = () => ko(new Refused("timeout"));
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
  let url: URL;
  try {
    url = new URL(parseLink(href));
  } catch {
    throw new Refused("url_refused");
  }
  if (url.port !== "") throw new Refused("url_refused");
  const host = classifyHost(url.hostname);
  if (host.kind === "refused") throw new Refused("url_refused");
  return { url, host };
}

async function verifiedAddresses(
  hop: Hop,
  signal: AbortSignal,
  deps: LinkPreviewDeps,
): Promise<string[]> {
  if (hop.host.kind === "ip") {
    if (!isAllowedAddress(hop.host.ip)) throw new Refused("url_refused");
    return [hop.host.ip];
  }
  // Point final : le résolveur n'ajoute aucun domaine de recherche.
  const name = `${hop.host.name}.`;
  const found = await withAbort(
    Promise.resolve()
      .then(() => (deps.resolve ?? defaultResolve)(name))
      .catch(() => {
        throw new Refused("dns");
      }),
    signal,
  );
  if (found.length === 0 || !found.every(isAllowedAddress))
    throw new Refused("dns");
  // Tri stable APRÈS la vérification de toutes les adresses : IPv4 d'abord (l'IPv6 est souvent injoignable).
  return [
    ...found.filter((ip) => isIP(ip) === 4),
    ...found.filter((ip) => isIP(ip) !== 4),
  ];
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
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "fr-BE,fr;q=0.9,en;q=0.8",
      "Accept-Encoding": "identity",
      Connection: "close",
    },
    // Callback TOUJOURS différé : si `connect()` échoue aussitôt (EAFNOSUPPORT, ENETUNREACH…), Node émet
    // l'erreur avant que ClientRequest ait posé son écouteur, d'où une uncaughtException qui tue le processus.
    lookup: (_name, opts, cb) => {
      const family = target.host.includes(":") ? 6 : 4;
      const all = (opts as { all?: boolean }).all;
      process.nextTick(() => {
        if (all) {
          (
            cb as unknown as (
              e: null,
              a: { address: string; family: number }[],
            ) => void
          )(null, [{ address: target.host, family }]);
        } else {
          cb(null, target.host, family);
        }
      });
    },
  };

  return new Promise<Outcome>((ok, ko) => {
    const req = request(options, (res) => {
      const status = res.statusCode ?? 0;
      const refuse = (reason: PreviewFailure, httpStatus?: number) => {
        res.destroy();
        req.destroy();
        ko(new Refused(reason, httpStatus));
      };
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = res.headers.location;
        if (
          typeof location !== "string" ||
          location === "" ||
          location.length > LINK_MAX
        ) {
          return refuse("redirect");
        }
        res.destroy();
        req.destroy();
        return ok({ redirect: location });
      }
      const type = String(res.headers["content-type"] ?? "")
        .trim()
        .toLowerCase();
      if (status < 200 || status > 299) {
        return refuse(
          [401, 403, 429, 503].includes(status) ? "blocked" : "status",
          validStatus(status),
        );
      }
      if (!/^text\/html(?:\s*;|$)/.test(type)) return refuse("not_html");

      const chunks: Buffer[] = [];
      let total = 0;
      let tail = "";
      let done = false;
      const finish = (found: boolean, reason: PreviewFailure = "too_large") => {
        if (done) return;
        done = true;
        res.destroy();
        req.destroy();
        if (!found) return ko(new Refused(reason));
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
      const cut = () => finish(false, signal.aborted ? "timeout" : "reset");
      res.on("error", cut);
      res.on("aborted", cut);
    });
    req.on("error", (error) =>
      ko(new Refused(classifyNetworkError(error, signal.aborted))),
    );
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
  // Seules des adresses déjà vérifiées sont essayées, dans l'ordre, IPv4 d'abord (IPv6 injoignable : on passe à la suivante).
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
// Ordre de préférence des balises d'image.
const IMAGE_KEYS = [
  "og:image:secure_url",
  "og:image",
  "twitter:image",
  "twitter:image:src",
];

/**
 * Titre et images (bruts, entités décodées, NON vérifiés) des <meta> du début de la page. `images` : candidats
 * dans l'ordre de préférence (og:image:secure_url, og:image, twitter:image, twitter:image:src) ; `image` : le
 * premier. Shopify donne un og:image en http:// et la même adresse en https dans og:image:secure_url.
 */
export function extractPreviewMeta(html: string): {
  title: string | null;
  image: string | null;
  images: string[];
} {
  const { title, images } = scanMeta(html);
  return { title, image: images[0] ?? null, images };
}

const PRICE_KEYS = [
  "product:price:amount",
  "product:price:currency",
  "og:price:amount",
  "og:price:currency",
];

function scanMeta(html: string): {
  title: string | null;
  images: string[];
  siteName: string | null;
  prices: Record<string, string | undefined>;
} {
  // Recherche insensible à la casse sur l'original : toLowerCase() peut allonger la chaîne (« İ ») et
  // décaler les indices.
  const headEnd = html.search(/<\/head/i);
  const head = headEnd === -1 ? html : html.slice(0, headEnd);
  let title: string | null = null;
  let siteName: string | null = null;
  // Première valeur de chaque propriété d'image.
  const found_: Record<string, string | undefined> = {};
  const prices: Record<string, string | undefined> = {};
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
    else if (IMAGE_KEYS.includes(key) && found_[key] === undefined)
      found_[key] = decodeEntities(content);
    else if (key === "og:site_name" && siteName === null)
      siteName = decodeEntities(content);
    else if (PRICE_KEYS.includes(key) && prices[key] === undefined)
      prices[key] = decodeEntities(content);
  }
  const images = IMAGE_KEYS.flatMap((key) => {
    const value = found_[key];
    return value === undefined ? [] : [value];
  });
  return { title, images, siteName, prices };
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

function productFieldFromLd<T>(
  value: unknown,
  budget: { n: number },
  pick: ProductPick<T>,
  depth = 0,
): T | null {
  if (depth > LD_MAX_DEPTH || budget.n++ > LD_MAX_NODES) return null;
  if (Array.isArray(value)) {
    for (const v of value) {
      if (budget.n > LD_MAX_NODES) return null;
      const found = productFieldFromLd(v, budget, pick, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const node = value as Record<string, unknown>;
  if (isProductType(node["@type"])) {
    const picked = pick(node);
    if (picked) return picked;
  }
  for (const key of ["@graph", "mainEntity", "itemListElement", "item"]) {
    if (key in node) {
      const found = productFieldFromLd(node[key], budget, pick, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

const pickProductName: ProductPick<string> = (node) =>
  typeof node.name === "string" && node.name.trim() !== "" ? node.name : null;

/** `image` d'un Product : une chaîne, un ImageObject (`url`), ou un tableau de l'un ou l'autre (3 au plus, tableau d'ImageObject compris). */
const pickProductImages: ProductPick<string[]> = (node) => {
  const out: string[] = [];
  const add = (v: unknown, depth = 0) => {
    if (out.length >= 3 || depth > 2) return;
    if (typeof v === "string" && v.trim() !== "") out.push(v);
    else if (Array.isArray(v)) for (const x of v) add(x, depth + 1);
    else if (typeof v === "object" && v !== null)
      add((v as Record<string, unknown>).url, depth + 1);
  };
  add(node.image);
  return out.length > 0 ? out : null;
};

function jsonLdProduct<T>(head: string, pick: ProductPick<T>): T | null {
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
      const found = productFieldFromLd(
        JSON.parse(head.slice(from, from + end)),
        { n: 0 },
        pick,
      );
      if (found) return found;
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
  scanned: ReturnType<typeof scanMeta> = scanMeta(html),
): string | null {
  const headEnd = html.search(/<\/head/i);
  const head = headEnd === -1 ? html : html.slice(0, headEnd);
  const { title: og, siteName } = scanned;
  const titleTag = /<title\b[^>]{0,300}>([^<]{0,500})/i.exec(head);
  const ldName = jsonLdProduct(head, pickProductName);
  const ld = ldName === null ? null : decodeEntities(ldName);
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
//
// `http://` (port par défaut) est passé en `https://` ICI, pour l'URL d'image seulement (Shopify publie son
// og:image en http://) : jamais pour la page lue, qui reste https (checkUrl). L'adresse obtenue repasse par
// TOUTES les vérifications de checkImageUrl (hôte, port, longueur, identifiants), comme toute autre image.
function cleanImage(raw: string, base: string): string | null {
  try {
    const url = new URL(raw.trim(), base);
    if (url.protocol === "http:" && url.port === "") url.protocol = "https:";
    return checkImageUrl(url.href);
  } catch {
    return null;
  }
}

/** Première image candidate qui passe les vérifications ; sinon pourquoi il n'y en a pas. */
function pickImage(
  candidates: string[],
  base: string,
): { imageUrl: string | null; imageIssue?: ImageIssue } {
  for (const raw of candidates) {
    const imageUrl = cleanImage(raw, base);
    if (imageUrl !== null) return { imageUrl };
  }
  return {
    imageUrl: null,
    imageIssue: candidates.length === 0 ? "absent" : "refused",
  };
}

const decodedPick = (head: string, pick: ProductPick<string>) => {
  const raw = jsonLdProduct(head, pick);
  return raw === null ? null : decodeEntities(raw);
};

/** Prix en centimes : JSON-LD, sinon product:price:*, sinon og:price:* ; devise EUR exigée pour les balises. */
function readPrice(
  head: string,
  prices: Record<string, string | undefined>,
): number | null {
  const ld = jsonLdProduct(head, pickOffersPrice);
  if (ld !== null) return ld;
  for (const ns of ["product", "og"]) {
    const currency = prices[`${ns}:price:currency`];
    if (currency?.trim().toUpperCase() !== "EUR") continue;
    const cents = parsePreviewPrice(prices[`${ns}:price:amount`]);
    if (cents !== null) return cents;
  }
  return null;
}

/** Marque : JSON-LD (s'il y en a une, elle seule décide), sinon og:site_name hors places de marché. */
function readBrand(
  head: string,
  siteName: string | null,
  hostname: string,
): string | null {
  const ld = decodedPick(head, pickBrand);
  if (ld !== null) return previewBrand(ld);
  return isMarketplaceHost(hostname) ? null : previewBrand(siteName);
}

function readCategory(head: string): string | null {
  const raw = decodedPick(head, pickCategory);
  if (raw === null) return null;
  try {
    return cleanText(raw, {
      max: 200,
      invalid: () => new Refused(),
      tooLong: () => new Refused(),
    });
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
        // Les balises <meta> d'abord ; l'image du Product en JSON-LD seulement en dernier recours.
        const candidates = [...meta.images];
        const headEnd = outcome.html.search(/<\/head/i);
        const head =
          headEnd === -1 ? outcome.html : outcome.html.slice(0, headEnd);
        candidates.push(
          ...(jsonLdProduct(head, pickProductImages) ?? []).map(decodeEntities),
        );
        const scanned = scanMeta(outcome.html);
        const { siteName, prices } = scanned;
        // Page de contrôle anti-robot : un marqueur ET aucun titre produit (og:title ni name JSON-LD).
        if (
          scanned.title === null &&
          jsonLdProduct(head, pickProductName) === null &&
          looksLikeBotPage(outcome.html)
        ) {
          return { ok: false, reason: "bot_page" };
        }
        return {
          ok: true,
          title: previewTitle(
            extractProductTitle(outcome.html, hop.url.hostname, scanned),
          ),
          ...pickImage(candidates, hop.url.href),
          priceCents: readPrice(head, prices),
          // L'hôte de la page FINALE (après redirections) décide des places de marché.
          brand: readBrand(head, siteName, hop.url.hostname),
          categoryHint: readCategory(head),
        };
      }
      if (redirects >= MAX_REDIRECTS) return { ok: false, reason: "redirect" };
      hop = checkUrl(new URL(outcome.redirect, hop.url).href);
    }
  } catch (error) {
    // Code fixe : jamais le message ni la cause de l'erreur.
    if (error instanceof Refused) {
      return error.status === undefined
        ? { ok: false, reason: error.reason }
        : { ok: false, reason: error.reason, status: error.status };
    }
    return { ok: false, reason: "network" };
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
