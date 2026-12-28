// Les écrans : la carte, un menu en bas, et un panneau qui ne montre qu'une vue à la fois.
import { camerasAutour, etatIci, type Etat, ruesVues } from "./alentours";
import type { Atlas } from "./atlas";
import type { Carte, Repere } from "./carte";
import { Communaute } from "./communaute";
import { Feuille, type Taille } from "./feuille";
import { CLES_CAMERAS, masquees } from "./filtres";
import { distance } from "./geo";
import { calculer, ErreurTrajet } from "./itineraire";
import { ANNONCES, annonceDuJour, boutiqueNative, EDITION, Pro } from "./offre";
import { type LonLat, reunir } from "./paquet";
import { plusProcheLibre } from "./placer";
import { type EtatPosition, Gps } from "./position";
import { chercher } from "./recherche";
import { DEFAUTS, type Reglages, type Valeurs } from "./reglages";
import { FAMILLES, GLYPHES } from "./reperes";
import * as textes from "./textes";
import { aspectDe, habillerPage, surTheme } from "./theme";
import { compterCameras, dansLaVille, type FicheCamera, type Ville } from "./ville";
import { choisies, NOMS_VILLES, type NomVille, VILLES, villeProche } from "./villes";
import { morceauxFilmes, zonesTraversees } from "./zones";

type Vue =
  | "accueil" | "recherche" | "attente" | "choix" | "itineraire" | "placer" | "fiche" | "repere" | "cameras" | "legende" | "filtres"
  | "compte" | "reglages" | "pro" | "ajout" | "moderation";
/** Ce qu'un lieu choisi va servir à faire. */
type But = "depart" | "arrivee" | "placer";

interface Bout {
  nom: string;
  point: LonLat;
  /** « Ma position » : le point se relit à chaque calcul. */
  moi?: true;
}

/** Déplacement à partir duquel « Hors champ » se recalcule. */
const BOUGE_M = 3;
const AVIS_MS = 7000;
const LANCEMENT_MS = 2600;
const LISTE_MAX = 40;
/** Écrans de menu : ils prennent toute la hauteur, avec le bandeau. Les autres laissent voir la carte. */
const HAUTES = new Set<Vue>(["cameras", "legende", "compte", "reglages", "pro", "moderation"]);
const HABITS = new Set<keyof Valeurs>(["theme", "palette", "encre", "zones", "transports", "commerces", "restos", "services", "culture", "densite", "noms", "fondues", ...CLES_CAMERAS]);
/** Ce que le panneau des filtres peut masquer. */
const FILTRES = [...NOMS_VILLES, ...CLES_CAMERAS, "transports", "commerces", "restos", "services", "culture", "noms"] as const;

const ICONES = { fixe: "cam-fixe", dome: "cam-dome", rotative: "cam-rotative", panoramique: "cam-panoramique", inconnu: "cam-inconnue" };
const TITRES: Record<But, string> = { depart: "D'où pars-tu ?", arrivee: "Où vas-tu ?", placer: "Autour de quel endroit ?" };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const presser = (id: string, oui: boolean) => $(id).setAttribute("aria-pressed", String(oui));

function icone(nom: string, classe = "ico", cap = 0): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", classe);
  svg.setAttribute("aria-hidden", "true");
  if (cap) svg.style.transform = `rotate(${Math.round(cap)}deg)`;
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `icons.svg#${nom}`);
  svg.append(use);
  return svg;
}

export class Interface {
  private vue: Vue = "accueil";
  private but: But = "arrivee";
  private depart: Bout | null = null;
  private arrivee: Bout | null = null;
  private gps = new Gps((e) => this.surPosition(e));
  private lieuPlacer: Bout | null = null;
  /** Change à chaque écran : une réponse du GPS arrivée trop tard ne reprend pas la main. */
  private jeton = 0;
  private minuterieAvis = 0;
  private communaute: Communaute;
  private calcul = false;
  private fiche: FicheCamera | null = null;
  private minuterie = 0;
  private feuille: Feuille;
  /** Où ramène la fermeture d'une fiche ou d'une aide ouverte depuis une liste. */
  private retour: Vue = "accueil";
  private seule: { id: string; auto: boolean } | null = null;
  private etat: Etat | null = null;
  private listeFaite: { point: LonLat; cle: string } | null = null;
  private repere: Repere | null = null;
  private veille: WakeLockSentinel | null = null;
  private pro = new Pro(localStorage);
  private boutique = boutiqueNative(window as never);
  private lancement = true;
  /** Change à chaque choix de villes : un paquet arrivé trop tard ne remet pas une ville masquée entre-temps. */
  private composition = 0;
  private manquantes: NomVille[] = [];

  constructor(private ville: Ville, private affichees: NomVille[], private atlas: Atlas, private carte: Carte, private reglages: Reglages) {
    this.feuille = new Feuille($("feuille"), $("poignee"), () => this.surTaille(), () => this.montrer("accueil"));
    this.compter();
    $("compteur").hidden = false;
    this.brancher();
    this.communaute = new Communaute(ville.paquet, ville, atlas, carte, {
      montrer: (vue) => this.montrer(vue),
      vue: () => this.vue,
      ouvrirFiche: (fiche) => this.ouvrirFiche(fiche),
      avertir: (message) => this.avertir(message),
      position: () => this.gps.demander(),
      mesurer: () => this.mesurer(),
      changerVille: (nouvelle) => this.changerVille(nouvelle),
    });
    this.brancherReglages();
    this.brancherPro();
    $<HTMLInputElement>("discretion").value = String(this.reglages.lire("discretion"));
    if (this.reglages.lire("relief")) this.basculer3d();
    this.montrer("accueil");
    void this.composer();
  }

  /** L'écran rose du lancement se replie dans le bandeau, qui s'en va à son tour. */
  accueillir(): void {
    const panne = $("panne");
    panne.classList.add("replie");
    const finir = () => (panne.hidden = true);
    panne.addEventListener("animationend", finir, { once: true });
    setTimeout(finir, 900);
    setTimeout(() => {
      this.lancement = false;
      this.bandeau();
    }, LANCEMENT_MS);
  }

  /** Le compteur, la date des données et l'état de chaque ville dans les filtres. */
  private compter(): void {
    const { manifest, zones } = this.ville.paquet;
    const fiches = [...this.ville.fiches.values()];
    $("total").textContent = compterCameras(fiches).toLocaleString("fr-FR");
    $("compteur-ville").textContent = this.affichees.length === 1 ? VILLES[this.affichees[0]].court : `${this.affichees.length} villes`;
    $("donnees").textContent =
      `Données du ${textes.dateDonnees(manifest.construit_le)}.` +
      (manifest.defauts_calibres ? "" : " Les zones sont estimées, pas mesurées : une caméra peut voir plus loin.");
    $("legende-modele").hidden = !zones.features.some((z) => z.properties.confiance === "modele");
    for (const nom of NOMS_VILLES) {
      const siennes = () => compterCameras(fiches.filter((f) => villeProche(f.point) === nom)).toLocaleString("fr-FR");
      $(`etat-${nom}`).textContent =
        !this.reglages.lire(nom) ? "Masquée" : this.affichees.includes(nom) ? `${siennes()} caméras` : this.manquantes.includes(nom) ? "Pas chargée" : "Chargement…";
    }
  }

  /** Charge les villes gardées par les filtres et les réunit sur la carte. */
  private async composer(): Promise<void> {
    const ici = ++this.composition;
    const voulues = choisies(this.reglages.tout());
    this.manquantes = [];
    this.compter();
    const paquets = await Promise.all(voulues.map((nom) => this.atlas.charger(nom).catch(() => null)));
    if (ici !== this.composition) return;
    this.manquantes = voulues.filter((_, i) => !paquets[i]);
    const pretes = voulues.filter((_, i) => paquets[i]);
    if (this.manquantes.length) this.avertir(textes.villesManquantes(this.manquantes.map((nom) => VILLES[nom].court)));
    // Aucune n'est arrivée : celles d'avant restent, plutôt qu'une carte vide.
    if (pretes.length && [...pretes].sort().join() !== [...this.affichees].sort().join()) {
      this.affichees = pretes;
      await this.communaute.changerPublique(reunir(paquets.filter((p) => p !== null)));
    }
    if (ici === this.composition) this.compter();
  }

  private async allerA(nom: NomVille): Promise<void> {
    this.montrer("accueil");
    this.carte.sauter(VILLES[nom].centre);
    if (this.affichees.includes(nom)) return;
    if (this.reglages.lire(nom)) await this.composer();
    else this.reglages.regler(nom, true);
  }

  /** D'autres villes, ou des ajouts de membres fondus dans la carte : ce qui est affiché se recalcule. */
  private changerVille(ville: Ville): void {
    this.ville = ville;
    this.carte.changerVille(ville);
    this.compter();
    this.temoin();
    this.listeFaite = null;
    if (this.vue === "cameras") this.lister();
    if (this.vue === "itineraire") this.tracer(false);
    if (this.vue === "placer" && this.lieuPlacer) this.placer(this.lieuPlacer, this.precisionPlacer, false);
    if (this.fiche) {
      const fiche = ville.fiches.get(this.fiche.camera.id);
      if (fiche) {
        this.decrire(fiche);
        this.communaute.surFicheRelue(fiche);
      }
      else this.montrer("accueil");
    }
  }

  panneDuFond(): void {
    $("fond").hidden = false;
  }

  private brancher(): void {
    this.carte.surAppui((point, fiche, repere) => this.appui(point, fiche, repere));
    this.carte.surGeste((enCours) => {
      document.body.classList.toggle("glisse", enCours && this.vue !== "ajout");
      if (!enCours) this.reglages.regler("ville", villeProche(this.carte.centre()));
    });
    for (const nom of NOMS_VILLES) $(`aller-${nom}`).addEventListener("click", () => void this.allerA(nom));
    addEventListener("online", () => this.manquantes.length && void this.composer());
    // Un second appui sur l'onglet ouvert ramène à la carte.
    const onglet = (id: string, vues: Vue[], ouvrir: () => void) =>
      $(id).addEventListener("click", () => (vues.includes(this.vue) ? this.quitter() : ouvrir()));
    $("nav-carte").addEventListener("click", () => this.quitter());
    onglet("filtres", ["filtres"], () => this.montrer("filtres"));
    $("filtres-tout").addEventListener("click", () => FILTRES.forEach((cle) => this.reglages.regler(cle, true)));
    onglet("nav-cameras", ["cameras"], () => this.montrer("cameras"));
    onglet("compte", ["compte"], () => this.communaute.ouvrirCompte());
    $("temoin").addEventListener("click", () => (this.gps.actuelle ? this.montrer("cameras") : void this.maPosition()));
    $("aide-carte").addEventListener("click", () => this.ouvrirDepuis("legende"));
    $("vers-legende").addEventListener("click", () => this.ouvrirDepuis("legende"));
    $("vers-reglages").addEventListener("click", () => this.montrer("reglages"));
    $("vers-pro").addEventListener("click", () => this.montrer("pro"));
    $("cameras-position").addEventListener("click", () => void this.maPosition());
    $("isolee-tout").addEventListener("click", () => {
      if (this.seule) this.isoler(null);
      else CLES_CAMERAS.forEach((cle) => this.reglages.regler(cle, true));
    });
    $("fiche-isoler").addEventListener("click", () => this.isoler(this.seule ? null : { id: this.fiche!.camera.id, auto: false }));
    $("repere-aller").addEventListener("click", () => {
      this.arrivee = { nom: this.repere!.nom, point: this.repere!.point };
      void this.itineraire();
    });
    $("repere-placer").addEventListener("click", () => this.placer({ nom: this.repere!.nom, point: this.repere!.point }, 0, true));
    document.querySelectorAll("[data-fermer]").forEach((b) => b.addEventListener("click", () => this.fermer()));
    $("chercher").addEventListener("click", () => this.rechercher("arrivee"));
    $("mode-itineraire").addEventListener("click", () => {
      if (this.vue === "itineraire") this.fermer();
      else if (this.arrivee) void this.itineraire();
      else this.rechercher("arrivee");
    });
    $("mode-placer").addEventListener("click", () => (this.vue === "placer" ? this.fermer() : void this.placerIci()));
    $("placer-ailleurs").addEventListener("click", () => this.choisirSurLaCarte("placer"));
    $("calcul").addEventListener("click", () => this.basculerCalcul());
    $("vue3d").addEventListener("click", () => this.basculer3d());
    $("ma-position").addEventListener("click", () => void this.maPosition());
    $("bout-depart").addEventListener("click", () => this.rechercher("depart"));
    $("bout-arrivee").addEventListener("click", () => this.rechercher("arrivee"));
    $("saisie").addEventListener("input", () => this.resultats());
    $("saisie").addEventListener("keydown", (e) => {
      if (e.key === "Enter") $("lieux").querySelector("button")?.click();
    });
    $("choisir-carte").addEventListener("click", () => this.choisirSurLaCarte(this.but));
    $("choisir-position").addEventListener("click", () => void this.choisirPosition());
    $("attente-carte").addEventListener("click", () => this.choisirSurLaCarte(this.but));
    $("discretion").addEventListener("input", () => {
      // Un calcul à la fois, même si le doigt glisse vite.
      clearTimeout(this.minuterie);
      this.minuterie = window.setTimeout(() => this.tracer(false), 40);
    });
    // Retenu au lâcher : la prochaine fois, le curseur repart de là.
    $("discretion").addEventListener("change", () => this.reglages.regler("discretion", $<HTMLInputElement>("discretion").valueAsNumber));
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (this.vue !== "accueil") this.fermer();
      else if (this.seule) this.isoler(null);
    });
    // La feuille change de hauteur avec son contenu ; les boutons flottants la suivent.
    const mesurer = () => this.mesurer();
    new ResizeObserver(mesurer).observe($("feuille"));
    addEventListener("resize", mesurer);
    visualViewport?.addEventListener("resize", mesurer);
    visualViewport?.addEventListener("scroll", mesurer);
  }

  private mesurer(): void {
    const feuille = $("feuille").getBoundingClientRect();
    const racine = document.documentElement.style;
    // Sur un grand écran ou un téléphone couché, le panneau est à côté : rien à pousser.
    const dessous = feuille.height > 0 && feuille.width >= innerWidth * 0.7;
    racine.setProperty("--feuille", `${dessous ? feuille.height : 0}px`);
    // Place restante au-dessus du panneau : la 3D s'efface d'abord, « Ma position » en dernier.
    // offsetTop ignore les glissements en cours : mesurer un bandeau à moitié sorti donnerait trop de place.
    const { offsetTop, offsetHeight } = $("haut");
    const place = dessous ? $("feuille").offsetTop - offsetTop - offsetHeight : Infinity;
    document.body.classList.toggle("sans-filtres", place < 200);
    document.body.classList.toggle("sans-3d", place < 140);
    document.body.classList.toggle("sans-outils", place < 74);
    // Le clavier de l'iPhone recouvre la page sans la réduire.
    racine.setProperty("--visible", `${visualViewport?.height ?? innerHeight}px`);
    racine.setProperty("--decalage", `${visualViewport?.offsetTop ?? 0}px`);
    // La feuille a changé de taille, donc le viseur de place : la caméra visée, elle, ne bouge pas.
    this.communaute?.recentrer();
  }

  // ——— Vues ———

  private montrer(vue: Vue): void {
    const change = vue !== this.vue;
    const auPanneau = $("feuille").contains(document.activeElement);
    this.vue = vue;
    this.jeton++;
    document.body.classList.toggle("cherche", vue === "recherche");
    document.body.dataset.feuille = vue === "accueil" ? "non" : "oui";
    $("feuille").hidden = vue === "accueil";
    $("viseur").hidden = vue !== "ajout";
    if (vue !== "ajout") this.carte.apercu(null);
    document.querySelectorAll<HTMLElement>(".vue").forEach((v) => (v.hidden = v.id !== `vue-${vue}`));
    if (vue !== "itineraire") this.carte.trajet(null);
    if (vue !== "placer") this.carte.horsChamp(null);
    if (vue !== "repere") this.carte.marquer(null);
    if (vue !== "fiche") {
      this.fiche = null;
      this.calcul = false;
      presser("calcul", false);
      this.carte.selection(null, false);
      // Un trajet ou une cachette calculés sans voir toutes les caméras tromperaient.
      if (this.seule && (this.seule.auto || vue === "itineraire" || vue === "placer")) this.isoler(null);
    }
    if (vue === "cameras") this.lister();
    if (vue === "compte" || vue === "pro") void this.dessinerPro();
    if (change) {
      this.feuille.regler(HAUTES.has(vue) ? "haute" : "normale");
      $("feuille").scrollTop = 0;
      const cible = vue === "accueil" ? (auPanneau ? $("nav-carte") : null) : $(`vue-${vue}`).querySelector<HTMLElement>("h2");
      cible?.focus({ preventScroll: true });
    } else this.surTaille();
    this.temoin();
  }

  private surTaille(): void {
    this.bandeau();
    this.onglets();
    this.mesurer();
  }

  /** Le bandeau n'apparaît qu'au lancement et au-dessus d'un écran de menu ouvert en grand. */
  private bandeau(): void {
    const taille: Taille | null = this.vue === "accueil" ? null : this.feuille.taille;
    document.body.dataset.bandeau = this.vue !== "recherche" && (this.lancement || taille === "haute") ? "oui" : "non";
  }

  private onglets(): void {
    const { vue, but, retour } = this;
    const lieu = vue === "recherche" || vue === "attente" || vue === "choix";
    const actif =
      vue === "itineraire" || (lieu && but !== "placer") ? "mode-itineraire"
      : vue === "placer" || lieu ? "mode-placer"
      : vue === "cameras" || (vue === "fiche" && retour === "cameras") ? "nav-cameras"
      : vue === "compte" || vue === "reglages" || vue === "pro" || vue === "moderation" || (vue === "legende" && retour === "compte") ? "compte"
      : "nav-carte";
    for (const b of document.querySelectorAll<HTMLElement>("#menu button")) {
      if (b.id === actif) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    }
  }

  /** Retient d'où l'on vient, pour y revenir en fermant. */
  private ouvrirDepuis(vue: "legende" | "fiche"): void {
    this.retour = this.vue === "cameras" || this.vue === "compte" ? this.vue : this.vue === vue ? this.retour : "accueil";
    this.montrer(vue);
  }

  /** Tout refermer : la carte, rien d'autre. */
  private quitter(): void {
    this.depart = this.arrivee = null;
    this.montrer("accueil");
  }

  private fermer(): void {
    // Fermer un choix de départ ou d'arrivée ramène au trajet en cours, s'il y en a un.
    const enCours = (this.vue === "recherche" || this.vue === "choix") && this.but !== "placer" && this.depart && this.arrivee;
    if (enCours) return void this.itineraire();
    if (this.vue === "reglages" || this.vue === "pro" || this.vue === "moderation") return this.communaute.ouvrirCompte();
    if ((this.vue === "legende" || this.vue === "fiche") && this.retour === "compte") return this.communaute.ouvrirCompte();
    if (this.vue === "fiche" && this.retour === "cameras") return this.montrer("cameras");
    this.quitter();
  }

  private appui(point: LonLat, fiche: FicheCamera | null, repere: Repere | null): void {
    if (this.vue === "ajout") return this.communaute.viser(point);
    if (this.vue === "choix") return void this.choisir(this.but, { nom: repere?.nom ?? "Point sur la carte", point: repere?.point ?? point });
    if (this.vue === "itineraire" || this.vue === "placer") return;
    if (fiche) this.ouvrirFiche(fiche);
    else if (repere) this.ouvrirRepere(repere);
    // Toucher le vide baisse ce qui cache la carte.
    else if (this.vue === "fiche" || this.vue === "repere") this.quitter();
  }

  // ——— Position ———

  private surPosition(e: EtatPosition): void {
    this.carte.moi(e.etat === "ok" ? e.point : null);
    this.temoin();
    if (this.vue === "cameras") this.lister();
    if (this.vue === "placer" && this.lieuPlacer?.moi) {
      if (e.etat !== "ok") this.avertir(textes.positionIndisponible(e));
      else if (distance(e.point, this.lieuPlacer.point) >= BOUGE_M || Math.abs(e.precisionM - this.precisionPlacer) > 5) this.placerSurMoi(false);
    }
  }

  /** Attend la position en le disant. null : l'utilisateur est passé à autre chose entre-temps. */
  private async localiser(but: But): Promise<EtatPosition | null> {
    if (this.gps.actuelle) return this.gps.actuelle;
    this.but = but;
    this.montrer("attente");
    const { jeton } = this;
    const e = await this.gps.demander();
    return jeton === this.jeton ? e : null;
  }

  private async maPosition(): Promise<void> {
    const { jeton } = this;
    $("ma-position").setAttribute("aria-busy", "true");
    const e = await this.gps.demander();
    $("ma-position").removeAttribute("aria-busy");
    if (jeton !== this.jeton) return;
    if (e.etat !== "ok") return this.avertir(textes.positionIndisponible(e));
    this.carte.cadrer([e.point], 17.5);
    if (!dansLaVille(this.ville, e.point)) this.avertir(`${textes.HORS_VILLE} ${textes.HORS_VILLE_DETAIL}`);
    else if (e.precisionM > textes.PRECISION_CORRECTE_M) this.avertir(textes.position(e)!);
  }

  private avertir(message: string): void {
    $("avis").textContent = message;
    $("avis").hidden = false;
    clearTimeout(this.minuterieAvis);
    this.minuterieAvis = window.setTimeout(() => ($("avis").hidden = true), AVIS_MS);
  }

  // ——— Suis-je filmé ? ———

  private temoin(): void {
    const e = this.gps.actuelle;
    const rayon = this.reglages.lire("rayon");
    const autour = e ? camerasAutour(this.ville, e.point, rayon) : [];
    const etat = e ? etatIci(this.ville, e.point, e.precisionM) : null;
    const t = etat ? textes.temoin(etat, autour.filter((v) => v.teVoit).length, compterCameras(autour.map((v) => v.fiche)), rayon) : { titre: "Suis-je filmé ici ?", detail: "Touche pour savoir" };
    $("temoin").dataset.etat = etat ?? "inconnu";
    $("temoin-titre").textContent = t.titre;
    $("temoin-detail").textContent = (e && textes.position(e)) || t.detail;
    document.body.classList.toggle("filme", etat === "filme" && this.reglages.lire("viseur"));
    if (etat === this.etat) return;
    // Annoncé et vibré seulement quand ça change, pas à chaque pas.
    if (etat) $("temoin-annonce").textContent = `${t.titre}. ${t.detail}.`;
    if (etat === "filme" && this.reglages.lire("vibrer")) navigator.vibrate?.([90, 60, 90]);
    this.etat = etat;
  }

  private lister(): void {
    const e = this.gps.actuelle;
    const rayon = this.reglages.lire("rayon");
    const centre = e?.point ?? this.carte.centre();
    const autour = camerasAutour(this.ville, centre, rayon);
    const cle = `${rayon} ${!!e} ${autour.map((v) => v.fiche.camera.id + v.teVoit).join()}`;
    // Refaire la liste à chaque seconde ferait perdre sa place à qui la lit ou la parcourt au clavier.
    if (this.listeFaite && this.listeFaite.cle === cle && distance(this.listeFaite.point, centre) < BOUGE_M) return;
    this.listeFaite = { point: centre, cle };
    const etat = e && etatIci(this.ville, e.point, e.precisionM);
    $("cameras-titre").textContent = !e ? "Dans ce coin" : etat === "dehors" ? textes.HORS_VILLE : "Autour de toi";
    $("cameras-sous").textContent = !e
      ? "Autour du centre de la carte. Avec ta position, la liste te suit."
      : etat === "dehors" ? textes.HORS_VILLE_DETAIL : textes.position(e) ?? "La liste te suit quand tu marches.";
    $("cameras-position").hidden = !!e;
    $("accueil-chiffres").hidden = !e || etat === "dehors";
    $("proches").textContent = String(compterCameras(autour.map((v) => v.fiche)));
    $("proches-rayon").textContent = `à ${rayon} m`;
    $("filme").textContent = etat === "filme" ? "oui" : etat === "peut-etre" ? "peut-être" : "rien de connu";
    $("filme").className = etat === "filme" || etat === "peut-etre" ? "rose" : "";
    const lignes = autour.slice(0, LISTE_MAX).map((v) => {
      const b = document.createElement("button");
      const texte = document.createElement("span");
      const [nom, detail] = [document.createElement("b"), document.createElement("small")];
      nom.textContent = textes.typeCamera(v.fiche.camera);
      detail.textContent = e && v.teVoit ? "Te voit" : v.teVoit ? "Voit ce point" : textes.source(v.fiche.camera);
      detail.className = v.teVoit ? "voit" : "";
      texte.append(nom, detail);
      const m = document.createElement("span");
      m.className = "num";
      m.textContent = textes.metres(v.distanceM);
      b.append(icone(ICONES[v.fiche.camera.type]), texte, m, icone("fleche", "cap", v.cap));
      b.addEventListener("click", () => this.ouvrirFiche(v.fiche));
      const li = document.createElement("li");
      li.append(b);
      return li;
    });
    if (!lignes.length && etat !== "dehors") {
      const li = document.createElement("li");
      li.className = "etat";
      li.textContent = `Aucune caméra relevée à ${rayon} m. Il peut y en avoir que personne n'a signalées.`;
      lignes.push(li);
    }
    $("voisines").replaceChildren(...lignes);
    this.annoncer($("annonce-cameras"));
  }

  // ——— Lieux de la carte ———

  private ouvrirRepere(repere: Repere): void {
    this.repere = repere;
    this.montrer("repere");
    $("repere-nom").textContent = repere.nom;
    $("repere-genre").textContent = repere.genre === repere.nom ? "Lieu relevé dans OpenStreetMap" : repere.genre;
    const [fort, suite] = textes.etatLieu(etatIci(this.ville, repere.point, 0), this.ville.zones.en(repere.point).length);
    const b = document.createElement("b");
    b.textContent = fort;
    $("repere-etat").replaceChildren(...(fort ? [b, suite] : [suite]));
    this.carte.marquer(repere.point);
  }

  // ——— Choisir un lieu ———

  private rechercher(but: But, avis?: string): void {
    this.but = but;
    $("recherche-titre").textContent = TITRES[but];
    $("recherche-sous").textContent = avis ?? "La recherche reste sur ton téléphone.";
    $<HTMLInputElement>("saisie").value = "";
    this.resultats();
    this.montrer("recherche");
    $("saisie").focus();
  }

  private resultats(): void {
    const texte = $<HTMLInputElement>("saisie").value;
    const trouves = chercher(this.ville.paquet.lieux, texte, villeProche(this.carte.centre()), 5);
    $("lieux").replaceChildren(
      ...trouves.map((lieu) => {
        const bouton = document.createElement("button");
        bouton.textContent = lieu.nom;
        if (this.affichees.length > 1) bouton.append(Object.assign(document.createElement("small"), { textContent: VILLES[lieu.ville].court }));
        bouton.addEventListener("click", () => void this.choisir(this.but, lieu));
        const li = document.createElement("li");
        li.append(bouton);
        return li;
      }),
    );
    $("recherche-vide").hidden = trouves.length > 0 || texte.trim().length < 3;
  }

  private choisirSurLaCarte(but: But, avis = ""): void {
    this.but = but;
    $("choix-titre").textContent = avis ? "Choisis un point" : { depart: "Touche ton départ", arrivee: "Touche ton arrivée", placer: "Touche un endroit" }[but];
    $("choix-sous").textContent = avis || "Sur la carte, là où tu veux.";
    this.montrer("choix");
  }

  private async choisirPosition(): Promise<void> {
    const { but } = this;
    const e = await this.localiser(but);
    if (!e) return;
    if (e.etat === "ok") await this.choisir(but, { nom: "Ma position", point: e.point, moi: true });
    else this.choisirSurLaCarte(but, textes.position(e)!);
  }

  private async choisir(but: But, lieu: Bout): Promise<void> {
    if (but === "placer") return this.placer(lieu, 0, true);
    this[but] = lieu;
    await this.itineraire();
  }

  // ——— Itinéraire ———

  private async itineraire(): Promise<void> {
    if (!this.arrivee) return this.rechercher("arrivee");
    if (!this.depart || this.depart.moi || this.arrivee.moi) {
      const e = await this.localiser("depart");
      if (!e) return;
      if (e.etat !== "ok") {
        this.depart = null;
        if (this.arrivee.moi) this.arrivee = null;
        return this.rechercher(this.arrivee ? "depart" : "arrivee", "Position introuvable : cherche une rue, ou choisis sur la carte.");
      }
      this.depart ??= { nom: "Ma position", point: e.point, moi: true };
    }
    $("nom-depart").textContent = this.depart.nom;
    $("nom-arrivee").textContent = this.arrivee.nom;
    this.montrer("itineraire");
    this.tracer(true);
  }

  private tracer(cadrer: boolean): void {
    if (!this.depart || !this.arrivee || this.vue !== "itineraire") return;
    const ici = this.gps.actuelle;
    if (ici) for (const bout of [this.depart, this.arrivee]) if (bout.moi) bout.point = ici.point;
    const imprecis = (this.depart.moi || this.arrivee.moi) && ici ? textes.position(ici) : null;
    $("t-imprecis").hidden = !imprecis;
    $("t-imprecis").textContent = imprecis;
    const discretion = $<HTMLInputElement>("discretion").valueAsNumber / 100;
    const entre = (d: number) => calculer(this.ville, this.depart!.point, this.arrivee!.point, d);
    try {
      const trajet = entre(discretion);
      const rapide = entre(0);
      const memes = Math.abs(trajet.longueurM - rapide.longueurM) < 1;
      $("t-duree").textContent = textes.duree(trajet.minutes);
      $("t-longueur").textContent = textes.metres(trajet.longueurM);
      $("t-filme").textContent = textes.metres(trajet.filmeM);
      $("t-cameras").textContent = String(zonesTraversees(this.ville.zones, trajet.trace).length);
      $("t-comparaison").textContent = textes.comparaison(trajet, rapide);
      this.carte.trajet({
        principal: trajet.trace,
        approches: trajet.approches,
        filmes: morceauxFilmes(this.ville.zones, trajet.trace),
        autre: memes ? null : rapide.trace,
      });
      this.resultatTrajet(null);
      if (cadrer) this.annoncer($("annonce-trajet"));
      if (cadrer) this.carte.cadrer([...trajet.trace, ...rapide.trace]);
    } catch (erreur) {
      if (!(erreur instanceof ErreurTrajet)) throw erreur;
      this.carte.trajet(null);
      this.resultatTrajet(textes.TRAJET_IMPOSSIBLE[erreur.raison]);
    }
  }

  private resultatTrajet(message: string | null): void {
    $("trajet-erreur").hidden = message === null;
    $("trajet-erreur").textContent = message;
    $("trajet-resultat").hidden = message !== null;
  }

  // ——— Hors champ ———

  private precisionPlacer = 0;

  private async placerIci(): Promise<void> {
    const e = await this.localiser("placer");
    if (!e) return;
    // Trop imprécise, la position ne dit pas de quel côté d'une zone on se trouve.
    if (e.etat === "ok" && e.precisionM <= textes.PRECISION_CORRECTE_M) this.placerSurMoi(true);
    else this.choisirSurLaCarte("placer", e.etat === "ok" ? `${textes.position(e)} Touche l'endroit où tu es.` : textes.position(e)!);
  }

  private placerSurMoi(cadrer: boolean): void {
    const { point, precisionM } = this.gps.actuelle!;
    this.placer({ nom: "Ma position", point, moi: true }, precisionM, cadrer);
  }

  private placer(lieu: Bout, precisionM: number, cadrer: boolean): void {
    if (this.vue !== "placer") this.montrer("placer");
    this.lieuPlacer = lieu;
    this.precisionPlacer = precisionM;
    const r = plusProcheLibre(this.ville, lieu.point, precisionM);
    $("placer-confiance").hidden = !r;
    $("placer-aller").hidden = !r || r.distanceM < 1;
    if (!r) {
      const dedans = dansLaVille(this.ville, lieu.point);
      $("placer-titre").textContent = dedans ? textes.AUCUN_ESPACE : textes.HORS_VILLE;
      $("placer-sous").textContent = dedans ? "" : textes.HORS_VILLE_DETAIL;
      this.carte.horsChamp(null);
      if (cadrer) this.carte.cadrer([lieu.point], 16);
      return;
    }
    const t = textes.horsChamp(r);
    $("placer-titre").textContent = t.titre;
    $("placer-sous").textContent = t.sous;
    this.encadre("placer-confiance", t.confiance, t.detail);
    this.carte.horsChamp({ de: lieu.point, vers: r.point });
    if (cadrer) this.carte.cadrer([lieu.point, r.point]);
    $("placer-aller").onclick = () => {
      this.depart = lieu;
      this.arrivee = { nom: "Hors champ", point: r.point };
      $<HTMLInputElement>("discretion").value = "100";
      void this.itineraire();
    };
  }

  // ——— Fiche caméra ———

  private ouvrirFiche(fiche: FicheCamera): void {
    const { calcul } = this;
    this.ouvrirDepuis("fiche");
    this.calcul = calcul;
    this.decrire(fiche);
    this.carte.cadrer([fiche.point]);
    this.communaute.surFiche(fiche);
    if (this.seule || this.reglages.lire("isoler")) this.isoler({ id: fiche.camera.id, auto: this.seule?.auto ?? true });
    void this.nommerRues(fiche);
  }

  /** « Elle voit : Place Grenette, Rue de la République. » */
  private async nommerRues(fiche: FicheCamera): Promise<void> {
    const { jeton } = this;
    $("fiche-rues").hidden = true;
    await this.carte.posee();
    const rues = ruesVues(this.ville, fiche, await this.carte.rues()).slice(0, 4);
    if (jeton !== this.jeton || !rues.length) return;
    $("fiche-rues").textContent = `Elle voit : ${rues.join(", ")}.`;
    $("fiche-rues").hidden = false;
  }

  /** N'afficher qu'une caméra. L'avertissement reste à l'écran : le reste filme toujours. */
  private isoler(seule: { id: string; auto: boolean } | null): void {
    this.seule = seule;
    this.carte.isoler(seule?.id ?? null);
    this.rappeler();
    presser("fiche-isoler", seule !== null);
  }

  private decrire(fiche: FicheCamera): void {
    const { calcul } = this;
    this.fiche = fiche;
    const { camera, zone } = fiche;
    $("fiche-icone").setAttribute("href", `icons.svg#${ICONES[camera.type]}`);
    $("fiche-titre").textContent = textes.typeCamera(camera);
    $("fiche-sous").textContent = textes.source(camera);
    const doute = textes.doute(camera);
    $("fiche-doute").hidden = !doute;
    $("fiche-doute").textContent = doute;
    const o = textes.origine(camera, zone, this.ville.paquet.manifest.defauts_calibres);
    this.encadre("fiche-origine", o.titre, o.texte);
    $("fiche-details").replaceChildren(
      ...textes.details(camera).flatMap(([nom, valeur]) => {
        const [dt, dd] = [document.createElement("dt"), document.createElement("dd")];
        dt.textContent = nom;
        dd.textContent = valeur;
        return [dt, dd];
      }),
    );
    $("calcul").hidden = !zone;
    presser("calcul", calcul);
    this.carte.selection(fiche, calcul);
    presser("fiche-isoler", this.seule !== null);
  }

  /** Tant que l'écran ne montre pas tout ce qui filme, il le dit. */
  private rappeler(): void {
    const v = this.reglages.tout();
    $("isolee-texte").textContent = this.seule ? "Une seule caméra affichée" : "Tu ne vois pas tout ce qui filme";
    $("isolee").hidden = !this.seule && !masquees(v);
    const actifs = FILTRES.filter((cle) => !v[cle]).length;
    $("filtres").classList.toggle("actif", actifs > 0);
    $("filtres").setAttribute("aria-label", actifs ? `Filtres de la carte, ${actifs} en cours` : "Filtres de la carte");
  }

  private basculerCalcul(): void {
    this.calcul = !this.calcul;
    presser("calcul", this.calcul);
    this.carte.selection(this.fiche, this.calcul);
  }

  private basculer3d(): void {
    const actif = $("vue3d").getAttribute("aria-pressed") !== "true";
    presser("vue3d", actif);
    this.carte.regler3d(actif);
  }

  // ——— Réglages ———

  private brancherReglages(): void {
    const champs = document.querySelectorAll<HTMLInputElement>("[data-reglage]");
    const montrer = () => {
      const v = this.reglages.tout();
      for (const c of champs) c.checked = c.type === "radio" ? String(v[c.dataset.reglage as keyof Valeurs]) === c.value : v[c.dataset.reglage as keyof Valeurs] === true;
    };
    // Un réglage que le téléphone ne sait pas faire ne se propose pas.
    const possibles: Partial<Record<keyof Valeurs, boolean>> = { vibrer: "vibrate" in navigator, ecran: "wakeLock" in navigator };
    for (const c of champs) {
      const cle = c.dataset.reglage as keyof Valeurs;
      if (possibles[cle] === false) c.closest<HTMLElement>(".reglage")!.hidden = true;
      c.addEventListener("change", () => {
        if (c.closest("[data-pro]") && !this.pro.actif) {
          montrer();
          return this.montrer("pro");
        }
        if (NOMS_VILLES.some((nom) => nom === cle) && !c.checked && choisies(this.reglages.tout()).length === 1) {
          montrer();
          return this.avertir("Garde au moins une ville.");
        }
        const valeur = c.type === "radio" ? (typeof DEFAUTS[cle] === "number" ? Number(c.value) : c.value) : c.checked;
        this.reglages.regler(cle, valeur as never);
      });
    }
    $("reglages-origine").addEventListener("click", () => this.reglages.remettre());
    this.reglages.surChangement((cle) => {
      if (cle === "ville") return;
      montrer();
      if (NOMS_VILLES.some((nom) => nom === cle)) void this.composer();
      habillerPage(this.reglages);
      if (HABITS.has(cle)) this.habiller();
      this.rappeler();
      if (cle === "rayon" && this.vue === "cameras") this.lister();
      if (cle === "rayon" || cle === "viseur") this.temoin();
      if (cle === "relief" && this.reglages.lire("relief") !== ($("vue3d").getAttribute("aria-pressed") === "true")) this.basculer3d();
      if (cle === "ecran") void this.garderEcran();
      if (cle === "vibrer" && this.reglages.lire("vibrer")) navigator.vibrate?.(90);
    });
    surTheme(this.reglages, () => this.habiller());
    // Le système éteint la veille forcée dès qu'on quitte l'app.
    document.addEventListener("visibilitychange", () => void this.garderEcran());
    void this.garderEcran();
    // Les mêmes pastilles que sur la carte, pour reconnaître ce qu'on masque.
    for (const { cle, couleur, genres } of FAMILLES) {
      const trace = document.createElementNS("http://www.w3.org/2000/svg", "path");
      trace.setAttribute("d", GLYPHES[genres[0].glyphe]);
      const svg = document.querySelector<SVGElement>(`[data-famille="${cle}"]`)!;
      svg.style.background = couleur;
      svg.append(trace);
    }
    montrer();
    this.rappeler();
  }

  private habiller(): void {
    this.carte.habiller(aspectDe(this.reglages)).catch(() => this.panneDuFond());
  }

  private async garderEcran(): Promise<void> {
    const vouloir = this.reglages.lire("ecran") && document.visibilityState === "visible";
    if (!vouloir) {
      await this.veille?.release();
      this.veille = null;
    } else if (!this.veille || this.veille.released) {
      // Batterie faible : le téléphone peut refuser, l'écran s'éteindra comme d'habitude.
      this.veille = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
    }
  }

  // ——— Édition Play Store : encart et achat ———

  private brancherPro(): void {
    if (EDITION === "libre") return;
    const relire = async () => {
      this.pro.retenir(await this.boutique!.possede());
      await this.dessinerPro();
    };
    if (this.boutique) relire().catch(() => {});
    $("pro-acheter").addEventListener("click", async () => {
      if (!(await this.boutique!.acheter())) return this.avertir("Achat annulé. Rien n'a été débité.");
      this.pro.retenir(true);
      await this.dessinerPro();
      this.avertir("Merci ! Angle Mort Pro est à toi.");
    });
    $("pro-restaurer").addEventListener("click", () =>
      relire().then(
        () => this.avertir(this.pro.actif ? "Ton achat est retrouvé." : "Aucun achat trouvé sur ce compte Google."),
        () => this.avertir("Google Play ne répond pas. Réessaie dans un moment."),
      ));
  }

  private async dessinerPro(): Promise<void> {
    $("vers-pro").hidden = EDITION === "libre";
    if (EDITION === "libre") return;
    const { actif } = this.pro;
    $("vers-pro-detail").textContent = actif ? "Activé, merci !" : "Sans encart, avec deux palettes";
    $("pro-acheter").hidden = actif || !this.boutique;
    $("pro-restaurer").hidden = actif || !this.boutique;
    $("pro-sous").textContent = actif ? "C'est activé sur ce téléphone. Merci !" : this.boutique ? "Pour soutenir l'app et enlever l'encart." : "L'achat se fait dans l'app Android.";
    for (const id of ["annonce-cameras", "annonce-trajet"]) if (actif) $(id).hidden = true;
    const prix = actif ? null : await this.boutique?.prix();
    $("pro-acheter").textContent = prix ? `Passer Pro · ${prix}` : "Passer Pro";
  }

  /** Un encart dans une liste ou sous un trajet, jamais sur la carte. */
  private annoncer(place: HTMLElement): void {
    place.hidden = EDITION === "libre" || this.pro.actif;
    if (place.hidden) return;
    const a = annonceDuJour(ANNONCES, new Date());
    const creer = <K extends keyof HTMLElementTagNameMap>(nom: K, texte: string, classe = "") => Object.assign(document.createElement(nom), { textContent: texte, className: classe });
    const boutons = creer("div", "", "rangee");
    if (a) boutons.append(Object.assign(creer("a", a.bouton, "bouton contour"), { href: a.lien, target: "_blank", rel: "noopener sponsored" }));
    const enlever = creer("button", a ? "Enlever" : "Voir Pro", "bouton contour");
    enlever.addEventListener("click", () => this.montrer("pro"));
    boutons.append(enlever);
    place.replaceChildren(
      creer("span", a ? `Publicité · ${a.annonceur}` : "Angle Mort", "mention"),
      creer("b", a?.titre ?? "Ni régie, ni traceur"),
      creer("span", a?.texte ?? "L'app vit d'un achat unique. Il enlève cet encart et ouvre deux palettes de carte."),
      boutons,
    );
  }

  private encadre(id: string, titre: string, texte: string): void {
    $(id).querySelector("strong")!.textContent = titre;
    $(id).querySelector("span")!.textContent = texte;
  }
}
