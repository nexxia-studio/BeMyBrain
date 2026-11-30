// Garde d'adresses réseau de la récupération d'aperçu (SSRF, tâche 40). Fonctions pures :
// aucun accès réseau, aucune résolution DNS, aucune dépendance.
//
// Politique : liste blanche. Seul l'unicast global public passe (IPv4 1.0.0.0 à 223.255.255.255,
// IPv6 2000::/3) moins les plages spéciales listées ci-dessous.
//
// Formes trompeuses (octal `0177.0.0.1`, hexadécimal `0x7f.1`, entier `2130706433`, abrégé
// `127.1`) : les résolveurs et les clients HTTP ne les lisent pas tous de la même façon.
// Les interpréter nous exposerait à un écart entre ce que nous vérifions et ce qui est contacté.
// Nous les refusons donc avant toute résolution ; aucune URL légitime n'en a besoin.
// La résolution DNS se fait dans `link-preview.ts` (tâche 41), qui passe chaque adresse
// obtenue à `isAllowedAddress` avant de s'y connecter.

type V4 = readonly [number, number, number, number];

// IPv4 stricte : quatre nombres décimaux ASCII, sans zéro en tête, de 0 à 255.
function parseIPv4(text: string): V4 | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    out.push(value);
  }
  return out as unknown as V4;
}

// IPv6 : huit groupes de 16 bits, `::` au plus une fois, IPv4 pointée seulement en fin d'adresse.
// Refuse zone id (`%`), crochets et tout caractère hors [0-9a-f:.].
function parseIPv6(text: string): number[] | null {
  if (!/^[0-9a-fA-F:.]+$/.test(text)) return null;
  const halves = text.split("::");
  if (halves.length > 2) return null;

  const parseSide = (side: string, allowV4: boolean): number[] | null => {
    if (side === "") return [];
    const items = side.split(":");
    const groups: number[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.includes(".")) {
        if (!allowV4 || i !== items.length - 1) return null;
        const v4 = parseIPv4(item);
        if (!v4) return null;
        groups.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(item)) return null;
        groups.push(parseInt(item, 16));
      }
    }
    return groups;
  };

  if (halves.length === 1) {
    const groups = parseSide(halves[0], true);
    return groups && groups.length === 8 ? groups : null;
  }
  const head = parseSide(halves[0], false);
  const tail = parseSide(halves[1], true);
  if (!head || !tail || head.length + tail.length > 7) return null;
  return [
    ...head,
    ...new Array<number>(8 - head.length - tail.length).fill(0),
    ...tail,
  ];
}

function isPublicIPv4([a, b, c]: V4): boolean {
  if (a < 1 || a > 223) return false; // 0/8, multicast, classe E, broadcast
  if (a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
  if (a === 169 && b === 254) return false; // lien-local, métadonnées cloud
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false; // 192.0.0/24, documentation
  if (a === 192 && b === 88 && c === 99) return false; // relais 6to4
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmark
  if (a === 198 && b === 51 && c === 100) return false; // documentation
  if (a === 203 && b === 0 && c === 113) return false; // documentation
  return true;
}

function isPublicIPv6(g: number[]): boolean {
  // IPv4 mappée en IPv6 (::ffff:0:0/96, toutes formes) : refusée sans exception, même pour une
  // IPv4 publique (décision de la spec). Elle sort de 2000::/3 et tombe dans le refus ci-dessous.
  // Tout le reste doit être dans 2000::/3. Cela refuse ::, ::1, IPv4-compatible (::a.b.c.d),
  // NAT64 (64:ff9b::/96, refusé sans interpréter l'adresse embarquée), unique-local fc00::/7
  // (dont fd00:ec2::254), lien-local fe80::/10 et multicast ff00::/8.
  if ((g[0] & 0xe000) !== 0x2000) return false;
  if (g[0] === 0x2002) return false; // 6to4
  if (g[0] === 0x2001 && g[1] < 0x0200) return false; // 2001::/23 : Teredo et protocoles IETF
  if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // documentation
  if (g[0] === 0x3fff && g[1] < 0x1000) return false; // documentation 3fff::/20
  if (g[0] === 0x5f00) return false; // SRv6
  return true;
}

// Adresse résolue (littérale, sans crochets ni zone) : vraie si on peut la contacter.
export function isAllowedAddress(ip: string): boolean {
  const v4 = parseIPv4(ip);
  if (v4) return isPublicIPv4(v4);
  const v6 = parseIPv6(ip);
  return v6 ? isPublicIPv6(v6) : false;
}

export type HostClass =
  | { kind: "ip"; ip: string }
  | { kind: "name"; name: string }
  | { kind: "refused" };

const REFUSED_SUFFIXES = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".home.arpa",
  ".arpa",
  // Domaines de réseaux privés courants (routeurs, entreprises) et TLD réservé.
  ".lan",
  ".home",
  ".corp",
  ".intranet",
  ".private",
  ".invalid",
];

// Trie un hôte (tel que lu dans une URL) AVANT résolution : adresse littérale autorisée,
// nom à résoudre, ou refus. Un nom doit avoir au moins deux libellés ASCII (IDN en punycode).
export function classifyHost(host: string): HostClass {
  const refused: HostClass = { kind: "refused" };
  if (!/^[\x21-\x7e]+$/.test(host)) return refused; // vide, espaces, contrôles, non ASCII

  if (host.startsWith("[") || host.endsWith("]")) {
    if (!(host.startsWith("[") && host.endsWith("]"))) return refused;
    const inner = host.slice(1, -1);
    if (!inner.includes(":") || !parseIPv6(inner)) return refused;
    return isAllowedAddress(inner) ? { kind: "ip", ip: inner } : refused;
  }
  if (host.includes(":")) return refused; // IPv6 sans crochets, port ou identifiants

  const name = host.toLowerCase().replace(/\.$/, "");
  const labels = name.split(".");
  // Dernier libellé numérique ou hexadécimal (`1`, `0x7f`) : forme d'adresse, jamais un nom.
  if (/^(0x[0-9a-f]*|[0-9]+)$/.test(labels[labels.length - 1])) {
    return isAllowedAddress(name) ? { kind: "ip", ip: name } : refused;
  }

  if (name.length > 253 || labels.length < 2) return refused;
  if (!labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l)))
    return refused;
  if (name === "localhost" || REFUSED_SUFFIXES.some((s) => name.endsWith(s)))
    return refused;
  return { kind: "name", name };
}
