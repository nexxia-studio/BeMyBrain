import { describe, expect, it } from "vitest";

import { checkImageUrl } from "./image-url";

describe("checkImageUrl : port", () => {
  it("refuse un port explicite autre que 443", () => {
    expect(checkImageUrl("https://images.example.test:8443/x.png")).toBeNull();
    expect(checkImageUrl("https://images.example.test:80/x.png")).toBeNull();
  });

  it("accepte le port 443 et le rend sous forme canonique, sans port", () => {
    expect(checkImageUrl("https://images.example.test:443/x.png")).toBe(
      "https://images.example.test/x.png",
    );
  });

  it("accepte une URL sans port", () => {
    expect(checkImageUrl("https://images.example.test/x.png")).toBe(
      "https://images.example.test/x.png",
    );
  });
});
