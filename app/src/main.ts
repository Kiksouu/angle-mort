import "./style.css";
import { Atlas } from "./atlas";
import { Carte } from "./carte";
import { Interface } from "./interface";
import { ErreurPaquet } from "./paquet";
import { PAQUET_ILLISIBLE } from "./textes";
import { Reglages } from "./reglages";
import { aspectDe, habillerPage, surTheme } from "./theme";
import { preparer } from "./ville";
import { choisies, NOMS_VILLES, VILLES } from "./villes";

const $ = (id: string) => document.getElementById(id)!;

const reglages = new Reglages();
habillerPage(reglages);
surTheme(reglages, () => habillerPage(reglages));

const atlas = new Atlas();

$("autres-villes").addEventListener("click", () => {
  for (const nom of NOMS_VILLES) reglages.regler(nom, true);
  void demarrer();
});

/** La dernière ville regardée ouvre la carte, les autres arrivent ensuite. Si elle est illisible, la suivante la remplace. */
async function premiere() {
  let panne: unknown;
  for (const nom of choisies(reglages.tout())) {
    try {
      const paquet = await atlas.charger(nom, (part) => {
        $("panne-texte").textContent = `Les caméras arrivent : ${Math.round(part * 100)} %`;
        $("jauge").style.setProperty("--part", String(part));
      });
      return { nom, paquet };
    } catch (erreur) {
      panne ??= erreur;
      // Sans réseau, les autres échoueraient aussi, chacune après vingt secondes.
      if (erreur instanceof ErreurPaquet && erreur.raison === "reseau") break;
    }
  }
  throw panne;
}

async function demarrer(): Promise<void> {
  $("reessayer").onclick = () => void demarrer();
  $("panne-titre").textContent = "Chargement…";
  $("panne-texte").textContent = "Les caméras arrivent.";
  $("reessayer").hidden = $("autres-villes").hidden = true;
  $("jauge").hidden = false;
  try {
    const { nom, paquet } = await premiere();
    const ville = preparer(paquet);
    let ui: Interface | null = null;
    const carte = await Carte.creer($("carte"), ville, VILLES[nom].centre, aspectDe(reglages), () => ui?.panneDuFond());
    document.body.classList.remove("sans-carte");
    ui = new Interface(ville, [nom], atlas, carte, reglages);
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
    $("autres-villes").hidden = NOMS_VILLES.every((nom) => reglages.lire(nom));
  }
}

void demarrer();
