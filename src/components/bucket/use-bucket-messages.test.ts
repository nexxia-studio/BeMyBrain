import { describe, expect, it } from "vitest";

import { BUCKET_ERROR_MESSAGES } from "@/modules/bucket/errors";

import en from "../../../messages/en.json";
import fr from "../../../messages/fr.json";
import { BUCKET_ERROR_CODES } from "./use-bucket-messages";

describe("codes d'erreur recopiés côté client (zod interdit dans le bundle client)", () => {
  it("sont ceux du module et ont un message FR et EN", () => {
    expect([...BUCKET_ERROR_CODES].sort()).toEqual(
      Object.keys(BUCKET_ERROR_MESSAGES).sort(),
    );
    for (const code of BUCKET_ERROR_CODES) {
      expect((fr.bucket.errors as Record<string, string>)[code]).toBeTruthy();
      expect((en.bucket.errors as Record<string, string>)[code]).toBeTruthy();
    }
  });
});
