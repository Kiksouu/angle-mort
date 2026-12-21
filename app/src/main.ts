import "./style.css";
import { Carte } from "./carte";
import { Interface } from "./interface";
import { chargerPaquet, ErreurPaquet } from "./paquet";
import { PAQUET_ILLISIBLE } from "./textes";
import { preparer } from "./ville";

const $ = (id: string) => document.getElementById(id)!;

async function demarrer(): Promise<void> {
  $("reessayer").onclick = () => void demarrer();
  $("panne-titre").textContent = "Chargement…";
  $("panne-texte").textContent = "Les caméras arrivent.";
  $("reessayer").hidden = true;
  try {
    const ville = preparer(await chargerPaquet(`${import.meta.env.BASE_URL}paquet`, {
      surProgres: (part) => ($("panne-texte").textContent = `Les caméras arrivent : ${Math.round(part * 100)} %`),
    }));
    let ui: Interface | null = null;
    const carte = await Carte.creer($("carte"), ville, () => ui?.panneDuFond());
    ui = new Interface(ville, carte);
    document.body.classList.remove("sans-carte");
    $("panne").hidden = true;
  } catch (erreur) {
    console.error(erreur);
    $("panne-titre").textContent = "Pas de caméras à afficher";
    // Seule une version neuve de l'app sait lire un nouveau format, et une app installée n'a pas de bouton recharger.
    if (erreur instanceof ErreurPaquet && erreur.raison === "format") $("reessayer").onclick = () => location.reload();
    $("panne-texte").textContent =
      erreur instanceof ErreurPaquet ? PAQUET_ILLISIBLE[erreur.raison] : "La carte ne peut pas s'afficher sur ce navigateur.";
    $("reessayer").hidden = false;
  }
}

void demarrer();
