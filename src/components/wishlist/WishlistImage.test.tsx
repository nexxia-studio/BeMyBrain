import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { WishlistImage } from "./WishlistImage";

const SRC = "https://images.example.test/casque.jpg";

describe("WishlistImage", () => {
  it("porte referrerPolicy no-referrer, chargement différé, décodage asynchrone et dimensions fixes", () => {
    const { container } = render(<WishlistImage src={SRC} />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(SRC);
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("decoding")).toBe("async");
    expect(img.getAttribute("width")).toBe("56");
    expect(img.getAttribute("height")).toBe("56");
    expect(img.getAttribute("alt")).toBe("");
  });

  it("affiche le repli neutre, même taille, quand l'image est en erreur", () => {
    const { container } = render(<WishlistImage src={SRC} />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByTestId("wishlist-image-fallback")).toBeTruthy();
  });

  it("affiche le repli sans image, sans requête", () => {
    const { container } = render(<WishlistImage src={null} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByTestId("wishlist-image-fallback")).toBeTruthy();
  });

  it("retente avec une nouvelle adresse après une erreur", () => {
    const { container, rerender } = render(<WishlistImage src={SRC} />);
    fireEvent.error(container.querySelector("img")!);
    rerender(<WishlistImage src="https://images.example.test/autre.jpg" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      "https://images.example.test/autre.jpg",
    );
  });

  it("une image qui charge ne montre pas le repli", () => {
    render(<WishlistImage src={SRC} />);
    expect(screen.queryByTestId("wishlist-image-fallback")).toBeNull();
  });
});
