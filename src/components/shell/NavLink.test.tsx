import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const pathname = vi.hoisted(() => ({ current: "/dashboard" }));

vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));
// Marqueur : distingue `next/link` (navigation côté client) d'un `<a>` simple.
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

import { NavLink } from "./NavLink";

function renderLink(href: string) {
  render(
    <NavLink href={href} active={false} className="x">
      cible
    </NavLink>,
  );
  return screen.getByRole("link", { name: "cible" });
}

describe("NavLink", () => {
  it("rend un <a> simple quand la section de CSP change (tableau de bord vers /lists)", () => {
    pathname.current = "/dashboard";
    expect(renderLink("/lists").hasAttribute("data-client-link")).toBe(false);
  });

  it("rend un <a> simple pour sortir de /lists/*", () => {
    pathname.current = "/lists/wishlist";
    expect(renderLink("/dashboard").hasAttribute("data-client-link")).toBe(
      false,
    );
  });

  it("garde next/link dans la même section", () => {
    pathname.current = "/dashboard";
    expect(renderLink("/tasks").hasAttribute("data-client-link")).toBe(true);
  });

  it("garde next/link entre deux chemins de /lists", () => {
    pathname.current = "/lists/bucket";
    expect(renderLink("/lists").hasAttribute("data-client-link")).toBe(true);
  });

  it("garde aria-current et la classe sur le <a> simple", () => {
    pathname.current = "/dashboard";
    render(
      <NavLink href="/lists" active className="x">
        cible
      </NavLink>,
    );
    const link = screen.getByRole("link", { name: "cible" });
    expect(link.getAttribute("aria-current")).toBe("page");
    expect(link.className).toContain("x");
  });
});
