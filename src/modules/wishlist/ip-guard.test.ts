// @vitest-environment node
import { describe, expect, it } from "vitest";

import { classifyHost, isAllowedAddress } from "./ip-guard";

describe("isAllowedAddress : IPv4 refusées", () => {
  it.each([
    ["bouclage", "127.0.0.1"],
    ["bouclage, fin de plage", "127.255.255.254"],
    ["10/8", "10.0.0.1"],
    ["10/8, fin", "10.255.255.255"],
    ["172.16/12, début", "172.16.0.1"],
    ["172.16/12, milieu", "172.20.5.5"],
    ["172.16/12, fin", "172.31.255.255"],
    ["192.168/16", "192.168.1.1"],
    ["lien-local", "169.254.1.1"],
    ["métadonnées cloud", "169.254.169.254"],
    ["CGNAT, début", "100.64.0.1"],
    ["CGNAT, fin", "100.127.255.255"],
    ["0.0.0.0/8", "0.0.0.0"],
    ["0.0.0.0/8, autre", "0.1.2.3"],
    ["multicast", "224.0.0.1"],
    ["multicast, fin", "239.255.255.255"],
    ["réservée classe E", "240.0.0.1"],
    ["broadcast", "255.255.255.255"],
    ["192.0.0.0/24", "192.0.0.8"],
    ["documentation 192.0.2/24", "192.0.2.1"],
    ["documentation 198.51.100/24", "198.51.100.1"],
    ["documentation 203.0.113/24", "203.0.113.1"],
    ["benchmark 198.18/15", "198.18.0.1"],
    ["benchmark 198.18/15, fin", "198.19.255.255"],
    ["relais 6to4 192.88.99/24", "192.88.99.1"],
  ])("refuse %s (%s)", (_nom, ip) => {
    expect(isAllowedAddress(ip)).toBe(false);
  });
});

describe("isAllowedAddress : IPv4 acceptées", () => {
  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "93.184.216.34",
    "172.15.255.255",
    "172.32.0.1",
    "100.63.255.255",
    "100.128.0.1",
    "169.253.1.1",
    "169.255.1.1",
    "198.17.255.255",
    "198.20.0.1",
    "223.255.255.254",
    "11.0.0.1",
    "126.255.255.255",
    "128.0.0.1",
  ])("accepte %s", (ip) => {
    expect(isAllowedAddress(ip)).toBe(true);
  });
});

describe("isAllowedAddress : IPv6", () => {
  it.each([
    ["bouclage", "::1"],
    ["non spécifiée", "::"],
    ["unique-local fc00", "fc00::1"],
    ["unique-local fd", "fd12:3456::1"],
    ["métadonnées AWS", "fd00:ec2::254"],
    ["lien-local", "fe80::1"],
    ["lien-local, fin de plage", "febf::1"],
    ["multicast", "ff02::1"],
    ["6to4", "2002::1"],
    ["6to4 embarquant une IP publique", "2002:0808:0808::1"],
    ["Teredo", "2001::1"],
    ["Teredo, forme longue", "2001:0:4136:e378:8000:63bf:3fff:fdd2"],
    ["documentation", "2001:db8::1"],
    ["IETF 2001::/23", "2001:1::1"],
    ["IPv4-compatible", "::8.8.8.8"],
    ["IPv4-compatible hexadécimal", "::808:808"],
    ["IPv4-compatible privée", "::10.0.0.1"],
    ["NAT64", "64:ff9b::808:808"],
    ["NAT64 embarquant une privée", "64:ff9b::10.0.0.1"],
    ["hors 2000::/3", "4000::1"],
    ["documentation 3fff", "3fff::1"],
    ["zone id", "fe80::1%eth0"],
    ["zone id sur une publique", "2606:4700:4700::1111%eth0"],
    ["crochets", "[::1]"],
    ["mappée privée 10/8", "::ffff:10.0.0.1"],
    ["mappée hexadécimale 10/8", "::ffff:a00:1"],
    ["mappée hexadécimale zéros", "::ffff:0a00:0001"],
    ["mappée bouclage", "::ffff:127.0.0.1"],
    ["mappée métadonnées", "::ffff:169.254.169.254"],
    ["mappée forme longue", "0:0:0:0:0:ffff:c0a8:101"],
    ["mappée en majuscules", "::FFFF:C0A8:101"],
    ["mappée 0.0.0.0", "::ffff:0:0"],
    ["SIIT ::ffff:0:0/96", "::ffff:0:8.8.8.8"],
    ["mappée publique pointée", "::ffff:8.8.8.8"],
    ["mappée publique hexadécimale", "::ffff:808:808"],
    ["mappée publique forme longue", "0:0:0:0:0:ffff:808:808"],
    ["mappée publique en majuscules", "::FFFF:8.8.8.8"],
  ])("refuse %s (%s)", (_nom, ip) => {
    expect(isAllowedAddress(ip)).toBe(false);
  });

  it.each([
    "2606:4700:4700::1111",
    "2001:4860:4860::8888",
    "2a00:1450:4007:80f::200e",
    "2001:200::1",
  ])("accepte %s", (ip) => {
    expect(isAllowedAddress(ip)).toBe(true);
  });
});

describe("isAllowedAddress : entrées invalides", () => {
  it.each([
    "",
    " ",
    "8.8.8.8 ",
    " 8.8.8.8",
    "8.8.8.8\n",
    "8.8.8",
    "8.8.8.8.8",
    "256.1.1.1",
    "08.8.8.8",
    "0177.0.0.1",
    "0x7f.0.0.1",
    "2130706433",
    "127.1",
    "８.８.８.８",
    "example.com",
    "1::2::3",
    ":::",
    "1:2:3:4:5:6:7:8:9",
    "1:2:3:4:5:6:7::8:9",
    "2606:4700:4700::1111:",
    "g::1",
  ])("refuse %j", (ip) => {
    expect(isAllowedAddress(ip)).toBe(false);
  });
});

describe("isAllowedAddress : propriété sur les IPv4 mappées en IPv6", () => {
  const hex = (a: number, b: number, c: number, d: number) =>
    `::ffff:${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;

  const privees: Array<[number, number, number, number]> = [];
  for (let b = 0; b < 256; b += 1) {
    privees.push(
      [10, b, 0, 1],
      [192, 168, b, 1],
      [127, b, 0, 1],
      [169, 254, b, 1],
    );
  }
  for (let b = 16; b < 32; b += 1) privees.push([172, b, 7, 9]);
  for (let b = 64; b < 128; b += 1) privees.push([100, b, 7, 9]);

  it("refuse toute IPv4 mappée, privée ou publique, en forme pointée et hexadécimale", () => {
    privees.push([8, 8, 8, 8], [1, 1, 1, 1], [93, 184, 216, 34]);

    for (const [a, b, c, d] of privees) {
      expect(isAllowedAddress(`::ffff:${a}.${b}.${c}.${d}`)).toBe(false);
      expect(isAllowedAddress(hex(a, b, c, d))).toBe(false);
    }
  });
});

describe("classifyHost : adresses littérales", () => {
  it("rend une IPv4 publique", () => {
    expect(classifyHost("8.8.8.8")).toEqual({ kind: "ip", ip: "8.8.8.8" });
  });

  it("rend une IPv6 publique entre crochets, sans les crochets", () => {
    expect(classifyHost("[2606:4700:4700::1111]")).toEqual({
      kind: "ip",
      ip: "2606:4700:4700::1111",
    });
  });

  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "169.254.169.254",
    "[::1]",
    "[fd00:ec2::254]",
    "[::ffff:10.0.0.1]",
    "[::ffff:a00:1]",
    "[::ffff:8.8.8.8]",
    "[::ffff:808:808]",
    "[fe80::1%eth0]",
    "[fe80::1%25eth0]",
  ])("refuse l'adresse privée %s", (host) => {
    expect(classifyHost(host)).toEqual({ kind: "refused" });
  });

  it.each([
    "[::1",
    "::1]",
    "[[::1]]",
    "[]",
    "[::1]:443",
    "[example.com]",
    "[8.8.8.8]",
    "::1",
    "2606:4700:4700::1111",
  ])("refuse l'hôte à crochets mal formés ou IPv6 sans crochets %s", (host) => {
    expect(classifyHost(host)).toEqual({ kind: "refused" });
  });
});

describe("classifyHost : formes d'adresse trompeuses refusées avant résolution", () => {
  it.each([
    ["octal", "0177.0.0.1"],
    ["octal partiel", "0177.1"],
    ["hexadécimal par octet", "0x7f.0.0.1"],
    ["hexadécimal abrégé", "0x7f.1"],
    ["hexadécimal entier", "0x7f000001"],
    ["hexadécimal majuscule", "0X7F000001"],
    ["entier unique", "2130706433"],
    ["entier unique public", "134744072"],
    ["forme abrégée", "127.1"],
    ["forme abrégée à trois parties", "127.0.1"],
    ["zéros en tête", "010.0.0.1"],
    ["cinq parties", "1.2.3.4.5"],
  ])("refuse %s (%j)", (_nom, host) => {
    expect(classifyHost(host)).toEqual({ kind: "refused" });
  });

  it("accepte 8.8.8.8. avec un point final, rendu sans le point", () => {
    expect(classifyHost("8.8.8.8.")).toEqual({ kind: "ip", ip: "8.8.8.8" });
  });

  it("refuse 127.0.0.1. avec un point final parce que l'adresse est privée", () => {
    expect(classifyHost("127.0.0.1.")).toEqual({ kind: "refused" });
  });
});

describe("classifyHost : syntaxe d'hôte refusée", () => {
  it.each([
    ["chiffres non ASCII", "８.８.８.８"],
    ["chiffres arabes", "٨.٨.٨.٨"],
    ["espace", "exa mple.com"],
    ["espace au bord", " example.com"],
    ["contrôle", "example.com\n"],
    ["nul", "example.com\0"],
    ["tabulation", "example\t.com"],
    ["vide", ""],
    ["identifiants", "user@example.com"],
    ["port", "example.com:443"],
    ["barre", "example.com/chemin"],
    ["pourcent", "example.com%2e"],
    ["lettres non ASCII", "exämple.com"],
    ["libellé vide", "example..com"],
    ["tiret en tête", "-a.example.com"],
    ["tiret en fin", "a-.example.com"],
    ["libellé trop long", `${"a".repeat(64)}.com`],
    [
      "nom trop long",
      `${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(20)}.com`,
    ],
  ])("refuse %s (%j)", (_nom, host) => {
    expect(classifyHost(host)).toEqual({ kind: "refused" });
  });
});

describe("classifyHost : noms locaux refusés", () => {
  it.each([
    ["nom à un seul libellé", "intranet"],
    ["localhost", "localhost"],
    ["localhost en majuscules", "LOCALHOST"],
    ["localhost avec point", "localhost."],
    ["sous-domaine de localhost", "app.localhost"],
    ["domaine .lan", "router.lan"],
    ["domaine .home", "nas.home"],
    ["domaine .corp", "x.corp"],
    ["domaine .intranet", "y.intranet"],
    ["domaine .private", "z.private"],
    ["domaine .invalid", "w.invalid"],
    [".local", "imprimante.local"],
    [".internal", "metadata.google.internal"],
    [".home.arpa", "box.home.arpa"],
    [".localdomain", "host.localdomain"],
    ["arpa", "1.0.0.127.in-addr.arpa"],
  ])("refuse %s (%j)", (_nom, host) => {
    expect(classifyHost(host)).toEqual({ kind: "refused" });
  });
});

describe("classifyHost : noms", () => {
  it.each([
    "example.com",
    "Example.COM",
    "www.exemple.be",
    "xn--bcher-kva.example",
    "a-b.c1.io",
    "sub.domaine.example.",
  ])("rend un nom pour %s, à résoudre", (host) => {
    expect(classifyHost(host).kind).toBe("name");
  });

  it("rend le nom normalisé, en minuscules et sans point final", () => {
    expect(classifyHost("Sub.Example.COM.")).toEqual({
      kind: "name",
      name: "sub.example.com",
    });
  });

  it("n'est pas piégé par un nom qui commence par des chiffres", () => {
    expect(classifyHost("1password.com")).toEqual({
      kind: "name",
      name: "1password.com",
    });
    expect(classifyHost("123.example.com")).toEqual({
      kind: "name",
      name: "123.example.com",
    });
  });
});
