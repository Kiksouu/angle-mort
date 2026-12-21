type Marges = Record<"top" | "bottom" | "left" | "right", number>;

/** Garde au moins un quart de l'écran pour la carte : au-delà, MapLibre refuse de cadrer. */
export function marges(largeur: number, hauteur: number, m: Marges): Marges {
  const h = Math.min(1, (largeur * 0.75) / (m.left + m.right));
  const v = Math.min(1, (hauteur * 0.75) / (m.top + m.bottom));
  return { top: m.top * v, bottom: m.bottom * v, left: m.left * h, right: m.right * h };
}
