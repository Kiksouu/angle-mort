import { expect, test } from "vitest";
import { apresGeste } from "./feuille";

test("tirer vers le bas baisse d'un cran, puis enlève le panneau", () => {
  expect(apresGeste("haute", 90, 0)).toBe("normale");
  expect(apresGeste("normale", 90, 0)).toBe("reduite");
  expect(apresGeste("reduite", 90, 0)).toBe("fermee");
});

test("tirer vers le haut remonte d'un cran", () => {
  expect(apresGeste("reduite", -60, 0)).toBe("normale");
  expect(apresGeste("normale", -60, 0)).toBe("haute");
  expect(apresGeste("haute", -60, 0)).toBe("haute");
});

test("un coup sec suffit, un petit tremblement ne fait rien", () => {
  expect(apresGeste("normale", 20, 0.8)).toBe("reduite");
  expect(apresGeste("normale", 12, 0.1)).toBe("normale");
  expect(apresGeste("normale", 260, 0.2)).toBe("fermee");
});
