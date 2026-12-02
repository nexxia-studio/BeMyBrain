import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "../../../messages/fr.json";

const pathname = vi.hoisted(() => ({ current: "/lists/shopping" }));

vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} data-client-link="" {...rest}>
      {children}
    </a>
  ),
}));

import { ListsSegments } from "./ListsSegments";

function renderSegments() {
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <ListsSegments />
    </NextIntlClientProvider>,
  );
}

describe("ListsSegments", () => {
  it("rend trois liens de navigation côté client", () => {
    renderSegments();
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/lists/shopping",
      "/lists/wishlist",
      "/lists/bucket",
    ]);
    for (const link of links)
      expect(link.hasAttribute("data-client-link")).toBe(true);
  });

  it("marque la liste ouverte par aria-current", () => {
    pathname.current = "/lists/wishlist";
    renderSegments();
    const current = screen
      .getAllByRole("link")
      .filter((l) => l.getAttribute("aria-current") === "page");
    expect(current.map((l) => l.getAttribute("href"))).toEqual([
      "/lists/wishlist",
    ]);
  });
});
