// Applique les réglages d'apparence à la page, et en déduit ceux de la carte.
import type { Aspect } from "./carte";
import { encreDe } from "./encres";
import type { Reglages } from "./reglages";

const nuit = matchMedia("(prefers-color-scheme: dark)");

export const sombre = (r: Reglages): boolean => r.lire("theme") === "sombre" || (r.lire("theme") === "auto" && nuit.matches);

export const aspectDe = (r: Reglages): Aspect => ({ ...r.tout(), sombre: sombre(r) });

export function habillerPage(r: Reglages): void {
  const racine = document.documentElement;
  racine.dataset.theme = sombre(r) ? "sombre" : "clair";
  racine.dataset.grand = r.lire("grand") ? "oui" : "non";
  racine.dataset.gaucher = r.lire("gaucher") ? "oui" : "non";
  racine.style.setProperty("--zone", encreDe(sombre(r), r.lire("encre")).zone);
}

/** Le téléphone passe en mode nuit pendant qu'on s'en sert. */
export function surTheme(r: Reglages, prevenir: () => void): void {
  nuit.addEventListener("change", () => {
    if (r.lire("theme") === "auto") prevenir();
  });
}
