// Images posées sur la carte, dessinées à la volée dans les encres du moment.
import type { Encre } from "./encres";
import { FAMILLES, GLYPHES, imageDe } from "./reperes";

export const DENSITE = 3;
/** Encre du trait des dessins : elle ne change pas la nuit, comme sur les icônes de l'interface. */
const TRAIT = "#1C1B33";

function toile(cote: number, dessiner: (c: CanvasRenderingContext2D) => void): ImageData {
  const c = document.createElement("canvas");
  c.width = c.height = cote * DENSITE;
  const ctx = c.getContext("2d")!;
  ctx.scale(DENSITE, DENSITE);
  dessiner(ctx);
  return ctx.getImageData(0, 0, c.width, c.width);
}

function rond(c: CanvasRenderingContext2D, x: number, y: number, r: number, fond: string | null, trait?: string, epais = 0): void {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  if (fond) {
    c.fillStyle = fond;
    c.fill();
  }
  if (trait) {
    c.strokeStyle = trait;
    c.lineWidth = epais;
    c.stroke();
  }
}

/** Un point rond par carreau. */
const trame = (couleur: string, taille: number, rayon: number) => toile(taille, (c) => rond(c, taille / 2, taille / 2, rayon, couleur));

/** Une caméra vue de dessus : l'œil au centre, et un bec du côté où elle regarde. */
function camera(e: Encre, genre: "oriente" | "tout" | "doute"): ImageData {
  return toile(44, (c) => {
    if (genre === "oriente") {
      c.beginPath();
      c.moveTo(22, 1.500);
      c.lineTo(32, 15);
      c.lineTo(12, 15);
      c.closePath();
      c.fillStyle = e.zone;
      c.strokeStyle = TRAIT;
      c.lineWidth = 2.500;
      c.lineJoin = "round";
      c.fill();
      c.stroke();
    }
    if (genre === "doute") {
      rond(c, 22, 22, 11.500, "#FFFFFF");
      rond(c, 22, 22, 9, "#FFFFFF", TRAIT, 2.500);
      return rond(c, 22, 22, 3.500, null, TRAIT, 2);
    }
    rond(c, 22, 22, 11.500, "#FFFFFF");
    rond(c, 22, 22, 9.800, TRAIT);
    rond(c, 22, 22, 5.200, e.zone);
    rond(c, 23.800, 20.200, 1.700, "#FFFFFF");
  });
}

/** Pastille carrée aux coins ronds : jamais confondue avec une caméra, qui est ronde. */
function repere(couleur: string, glyphe: string, e: Encre): ImageData {
  return toile(26, (c) => {
    c.beginPath();
    c.roundRect(2, 2, 22, 22, 7);
    c.fillStyle = couleur;
    c.strokeStyle = e.papier;
    c.lineWidth = 2;
    c.fill();
    c.stroke();
    c.translate(5.500, 5.500);
    c.scale(0.625, 0.625);
    c.fillStyle = "#FFFFFF";
    c.fill(new Path2D(GLYPHES[glyphe]), "evenodd");
  });
}

export function dessins(e: Encre): Map<string, ImageData> {
  const images = new Map([
    ["trame-eau", trame(e.eauTrame, 9, 1.300)],
    ["trame-fine", trame(e.zone, 5, 1.900)],
    ["trame-grosse", trame(e.zone, 9, 2.700)],
    ["camera-oriente", camera(e, "oriente")],
    ["camera-tout", camera(e, "tout")],
    ["camera-doute", camera(e, "doute")],
  ]);
  for (const famille of FAMILLES) for (const genre of famille.genres) images.set(imageDe(famille, genre), repere(famille.couleur, genre.glyphe, e));
  return images;
}
