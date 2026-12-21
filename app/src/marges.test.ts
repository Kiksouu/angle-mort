import { expect, test } from "vitest";
import { marges } from "./marges";

test("sur un petit écran, les marges laissent toujours de la place à la carte", () => {
  const m = marges(667, 375, { top: 200, bottom: 300, left: 40, right: 40 });
  expect(m.top + m.bottom).toBeLessThanOrEqual(375 * 0.75 + 0.01);
  expect(m.left).toBe(40);
});
