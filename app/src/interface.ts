// Les écrans : une feuille au bas de la carte, une vue à la fois.
import type { Carte } from "./carte";
import { Communaute } from "./communaute";
import { distance } from "./geo";
import { calculer, ErreurTrajet } from "./itineraire";
import type { LonLat } from "./paquet";
import { plusProcheLibre } from "./placer";
import { type EtatPosition, Gps } from "./position";
import { chercher } from "./recherche";
import * as textes from "./textes";
import { dansLaVille, type FicheCamera, type Ville } from "./ville";
import { morceauxFilmes, zonesTraversees } from "./zones";

type Vue = "accueil" | "recherche" | "attente" | "choix" | "itineraire" | "placer" | "fiche" | "compte" | "ajout" | "moderation";
/** Ce qu'un lieu choisi va servir à faire. */
type But = "depart" | "arrivee" | "placer";

interface Bout {
  nom: string;
  point: LonLat;
  /** « Ma position » : le point se relit à chaque calcul. */
  moi?: true;
}

/** Déplacement à partir duquel « Où me placer » se recalcule. */
const BOUGE_M = 3;
const AVIS_MS = 7000;

const ICONES = { fixe: "cam-fixe", dome: "cam-dome", rotative: "cam-rotative", panoramique: "cam-panoramique", inconnu: "cam-dome" };
const TITRES: Record<But, string> = { depart: "D'où pars-tu ?", arrivee: "Où vas-tu ?", placer: "Autour de quel endroit ?" };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const presser = (id: string, oui: boolean) => $(id).setAttribute("aria-pressed", String(oui));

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

  constructor(private ville: Ville, private carte: Carte) {
    const { manifest } = ville.paquet;
    this.compter();
    $("compteur").hidden = false;
    $("donnees").textContent =
      `Données du ${textes.dateDonnees(manifest.construit_le)}.` +
      (manifest.defauts_calibres ? "" : " Les zones sont estimées, pas mesurées : une caméra peut voir plus loin.");
    this.brancher();
    this.communaute = new Communaute(ville.paquet, ville, carte, {
      montrer: (vue) => this.montrer(vue),
      vue: () => this.vue,
      ouvrirFiche: (fiche) => this.ouvrirFiche(fiche),
      avertir: (message) => this.avertir(message),
      position: () => this.gps.demander(),
      mesurer: () => this.mesurer(),
      changerVille: (nouvelle) => this.changerVille(nouvelle),
    });
    this.montrer("accueil");
  }

  private compter(): void {
    $("total").textContent = this.ville.fiches.size.toLocaleString("fr-FR");
  }

  /** Les ajouts des membres viennent d'être fondus dans la carte : ce qui est affiché se recalcule. */
  private changerVille(ville: Ville): void {
    this.ville = ville;
    this.carte.changerVille(ville);
    this.compter();
    if (this.vue === "accueil") this.accueil();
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
    this.carte.surAppui((point, fiche) => this.appui(point, fiche));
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
    $("vue3d").addEventListener("click", () => {
      const actif = $("vue3d").getAttribute("aria-pressed") !== "true";
      presser("vue3d", actif);
      this.carte.regler3d(actif);
    });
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
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.vue !== "accueil") this.fermer();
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
    racine.setProperty("--feuille", `${feuille.height}px`);
    // Place restante entre les modes et la feuille : la 3D s'efface d'abord, « Ma position » en dernier.
    const place = feuille.width < innerWidth * 0.7 ? Infinity : feuille.top - $("haut").getBoundingClientRect().bottom;
    document.body.classList.toggle("sans-3d", place < 130);
    document.body.classList.toggle("sans-outils", place < 60);
    // Le clavier de l'iPhone recouvre la page sans la réduire.
    racine.setProperty("--visible", `${visualViewport?.height ?? innerHeight}px`);
    racine.setProperty("--decalage", `${visualViewport?.offsetTop ?? 0}px`);
    // La feuille a changé de taille, donc le viseur de place : la caméra visée, elle, ne bouge pas.
    this.communaute?.recentrer();
  }

  // ——— Vues ———

  private montrer(vue: Vue): void {
    const change = vue !== this.vue;
    this.vue = vue;
    this.jeton++;
    document.body.classList.toggle("cherche", vue === "recherche");
    $("viseur").hidden = vue !== "ajout";
    if (vue !== "ajout") this.carte.apercu(null);
    document.querySelectorAll<HTMLElement>(".vue").forEach((v) => (v.hidden = v.id !== `vue-${vue}`));
    presser("mode-itineraire", vue === "itineraire");
    presser("mode-placer", vue === "placer");
    if (vue !== "itineraire") this.carte.trajet(null);
    if (vue !== "placer") this.carte.horsChamp(null);
    if (vue !== "fiche") {
      this.fiche = null;
      this.calcul = false;
      presser("calcul", false);
      this.carte.selection(null, false);
    }
    if (vue === "accueil") this.accueil();
    if (change) {
      $("feuille").scrollTop = 0;
      $(`vue-${vue}`).querySelector<HTMLElement>("h2")!.focus({ preventScroll: true });
    }
  }

  private fermer(): void {
    // Fermer un choix de départ ou d'arrivée ramène au trajet en cours, s'il y en a un.
    const enCours = (this.vue === "recherche" || this.vue === "choix") && this.but !== "placer" && this.depart && this.arrivee;
    if (enCours) void this.itineraire();
    else {
      this.depart = this.arrivee = null;
      this.montrer("accueil");
    }
  }

  private appui(point: LonLat, fiche: FicheCamera | null): void {
    if (this.vue === "ajout") this.communaute.viser(point);
    else if (this.vue === "choix") void this.choisir(this.but, { nom: "Point sur la carte", point });
    else if (fiche && this.vue !== "itineraire" && this.vue !== "placer") this.ouvrirFiche(fiche);
  }

  // ——— Position ———

  private surPosition(e: EtatPosition): void {
    this.carte.moi(e.etat === "ok" ? e.point : null);
    if (this.vue === "accueil") this.accueil();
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
    if (this.vue === "accueil") return;
    if (!dansLaVille(this.ville, e.point)) this.avertir(`${textes.HORS_VILLE} ${textes.HORS_VILLE_DETAIL}`);
    else if (e.precisionM > textes.PRECISION_CORRECTE_M) this.avertir(textes.position(e)!);
  }

  private avertir(message: string): void {
    $("avis").textContent = message;
    $("avis").hidden = false;
    clearTimeout(this.minuterieAvis);
    this.minuterieAvis = window.setTimeout(() => ($("avis").hidden = true), AVIS_MS);
  }

  private accueil(): void {
    const e = this.gps.actuelle;
    const dedans = e && dansLaVille(this.ville, e.point);
    $("accueil-chiffres").hidden = !dedans;
    $("accueil-titre").textContent = !e ? "Qui filme ici ?" : dedans ? "Autour de toi" : textes.HORS_VILLE;
    $("accueil-sous").textContent =
      e && !dedans ? textes.HORS_VILLE_DETAIL : (e && textes.position(e)) || "Touche une caméra ou sa zone pour savoir ce qu'elle voit.";
    if (!dedans) return;
    $("proches").textContent = String([...this.ville.fiches.values()].filter((f) => distance(f.point, e.point) <= 100).length);
    const filme = this.ville.zones.en(e.point).length > 0;
    // Le GPS n'est jamais exact : à portée d'erreur d'une zone, l'app ne tranche pas.
    const proche = this.ville.zones.en(e.point, e.precisionM).length > 0;
    $("filme").textContent = filme ? "oui" : proche ? "peut-être" : "rien de connu";
    $("filme").className = filme || proche ? "rose" : "";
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
    const trouves = chercher(this.ville.paquet.lieux, texte, 5);
    $("lieux").replaceChildren(
      ...trouves.map((lieu) => {
        const bouton = document.createElement("button");
        bouton.textContent = lieu.nom;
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

  // ——— Où me placer ———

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
    this.montrer("fiche");
    this.calcul = calcul;
    this.decrire(fiche);
    this.carte.cadrer([fiche.point]);
    this.communaute.surFiche(fiche);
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
    presser("calcul", calcul);
    this.carte.selection(fiche, calcul);
  }

  private basculerCalcul(): void {
    if (this.fiche) {
      this.calcul = !this.calcul;
      presser("calcul", this.calcul);
      this.carte.selection(this.fiche, this.calcul);
      return;
    }
    const centre = this.carte.centre();
    const proche = [...this.ville.fiches.values()]
      .filter((f) => f.zone)
      .reduce((a, b) => (distance(b.point, centre) < distance(a.point, centre) ? b : a));
    this.calcul = true;
    this.ouvrirFiche(proche);
  }

  private encadre(id: string, titre: string, texte: string): void {
    $(id).querySelector("strong")!.textContent = titre;
    $(id).querySelector("span")!.textContent = texte;
  }
}
