import "./style.css";
import { Carte } from "./carte";
import { Interface } from "./interface";
import { ADRESSE_PAQUET, chargerPaquet, ErreurPaquet } from "./paquet";
import { PAQUET_ILLISIBLE } from "./textes";
import { Reglages } from "./reglages";
import { aspectDe, habillerPage, surTheme } from "./theme";
import { preparer } from "./ville";
import { VILLE, VILLES } from "./villes";

const $ = (id: string) => document.getElementById(id)!;

const reglages = new Reglages();
habillerPage(reglages);
surTheme(reglages, () => habillerPage(reglages));

$("carte").setAttribute("aria-label", `Carte des caméras de ${VILLE.nom}`);
$("legende-ville").textContent = VILLE.nom;
$("retour-grenoble").addEventListener("click", () => {
  reglages.regler("ville", "grenoble");
  location.reload();
});

async function demarrer(): Promise<void> {
  $("reessayer").onclick = () => void demarrer();
  $("panne-titre").textContent = "Chargement…";
  $("panne-texte").textContent = "Les caméras arrivent.";
  $("reessayer").hidden = $("retour-grenoble").hidden = true;
  $("jauge").hidden = false;
  try {
    const ville = preparer(await chargerPaquet(ADRESSE_PAQUET, {
      surProgres: (part) => {
        $("panne-texte").textContent = `Les caméras arrivent : ${Math.round(part * 100)} %`;
        $("jauge").style.setProperty("--part", String(part));
      },
    }));
    let ui: Interface | null = null;
    const carte = await Carte.creer($("carte"), ville, aspectDe(reglages), () => ui?.panneDuFond());
    document.body.classList.remove("sans-carte");
    ui = new Interface(ville, carte, reglages);
    ui.accueillir();
  } catch (erreur) {
    console.error(erreur);
    $("panne").hidden = false;
    $("jauge").hidden = true;
    $("panne-titre").textContent = "Pas de caméras à afficher";
    // Seule une version neuve de l'app sait lire un nouveau format, et une app installée n'a pas de bouton recharger.
    if (erreur instanceof ErreurPaquet && erreur.raison === "format") $("reessayer").onclick = () => location.reload();
    $("panne-texte").textContent =
      erreur instanceof ErreurPaquet ? PAQUET_ILLISIBLE[erreur.raison] : "La carte ne peut pas s'afficher sur ce navigateur.";
    $("reessayer").hidden = false;
    $("retour-grenoble").hidden = VILLE === VILLES.grenoble;
  }
}

void demarrer();
