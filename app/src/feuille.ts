// Le panneau du bas : on le baisse, on le remonte ou on l'enlève, au doigt ou au clavier.

export type Taille = "reduite" | "normale" | "haute";

const CRAN_PX = 48;
const COUP_SEC = 0.5; // px par ms
const LONG_PX = 220;
const TAILLES: Taille[] = ["reduite", "normale", "haute"];

/** Où finit le panneau après un geste de dy pixels (positif : vers le bas). */
export function apresGeste(taille: Taille, dy: number, vitesse: number): Taille | "fermee" {
  if (dy > LONG_PX) return "fermee";
  const sens = Math.abs(dy) >= CRAN_PX || Math.abs(vitesse) >= COUP_SEC ? Math.sign(dy) : 0;
  const rang = TAILLES.indexOf(taille) - sens;
  return rang < 0 ? "fermee" : TAILLES[Math.min(rang, TAILLES.length - 1)];
}

export class Feuille {
  private debut: { y: number; t: number } | null = null;

  constructor(private el: HTMLElement, private poignee: HTMLElement, private surTaille: () => void, private surFermeture: () => void) {
    poignee.addEventListener("click", (e) => {
      // Un clic à la souris ou au doigt arrive après le geste, déjà traité ; au clavier, detail vaut 0.
      if (e.detail === 0) this.regler(this.taille === "reduite" ? "normale" : "reduite");
    });
    el.addEventListener("pointerdown", (e) => {
      const cible = e.target as HTMLElement;
      if (e.button !== 0 || (cible !== poignee && !cible.closest(".entete")) || cible.closest(".rond, .bout, input")) return;
      this.debut = { y: e.clientY, t: e.timeStamp };
      el.setPointerCapture(e.pointerId);
      el.classList.add("tiree");
    });
    el.addEventListener("pointermove", (e) => {
      if (this.debut) el.style.transform = `translateY(${Math.max(0, e.clientY - this.debut.y)}px)`;
    });
    const finir = (e: PointerEvent) => {
      if (!this.debut) return;
      const dy = e.clientY - this.debut.y;
      const vitesse = dy / Math.max(1, e.timeStamp - this.debut.t);
      this.debut = null;
      el.classList.remove("tiree");
      el.style.transform = "";
      if (e.type === "pointercancel") return;
      if (Math.abs(dy) < 6) {
        if (e.target === poignee || (this.taille === "reduite")) this.regler(this.taille === "reduite" ? "normale" : "reduite");
        return;
      }
      const suite = apresGeste(this.taille, dy, vitesse);
      if (suite === "fermee") this.surFermeture();
      else this.regler(suite);
    };
    el.addEventListener("pointerup", finir);
    el.addEventListener("pointercancel", finir);
  }

  get taille(): Taille {
    return this.el.dataset.taille as Taille;
  }

  regler(taille: Taille): void {
    this.el.dataset.taille = taille;
    if (taille === "reduite") this.el.scrollTop = 0;
    this.poignee.setAttribute("aria-expanded", String(taille !== "reduite"));
    this.poignee.setAttribute("aria-label", taille === "reduite" ? "Remonter le panneau" : "Baisser le panneau");
    this.surTaille();
  }
}
