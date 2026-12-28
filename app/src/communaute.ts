// Les écrans des membres : compte, votes et commentaires d'une fiche, ajout, correction, modération.
import type { Atlas } from "./atlas";
import type { Carte } from "./carte";
import { type Contributions, deLaVille, fusionner } from "./contributions";
import type { Camera, LonLat, Paquet, TypeCamera } from "./paquet";
import { reduire } from "./photo";
import type { EtatPosition } from "./position";
import { COMPTES_OUVERTS, dejaConnecte, ErreurServeur, type FicheMembres, type Profil, type Proposition, type Saisie, Serveur } from "./serveur";
import * as textes from "./textes";
import { dansLaVille, type FicheCamera, preparer, relever, type Ville } from "./ville";
import { villeProche } from "./villes";
import { SANS_BATIMENTS, zoneDe } from "./vision";

/** Ce que l'interface principale prête à ces écrans. */
export interface Hote {
  montrer(vue: "accueil" | "compte" | "ajout" | "moderation"): void;
  vue(): string;
  ouvrirFiche(fiche: FicheCamera): void;
  avertir(message: string): void;
  position(): Promise<EtatPosition>;
  /** Remet à jour la place de la feuille et du viseur. */
  mesurer(): void;
  changerVille(ville: Ville): void;
}

/** Au retour dans l'app après ce délai, les contributions sont relues. */
const PERIMEES_MS = 10 * 60_000;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function element<K extends keyof HTMLElementTagNameMap>(nom: K, texte = "", classe = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(nom);
  // Toujours du texte, jamais du HTML : un commentaire peut contenir n'importe quoi.
  e.textContent = texte;
  if (classe) e.className = classe;
  return e;
}

function bouton(texte: string, classe: string, action: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = element("button", texte, classe);
  b.type = "button";
  b.addEventListener("click", () => action(b));
  return b;
}

export class Communaute {
  private serveur: Serveur | null = null;
  private profil: Profil | null = null;
  private contributions: Contributions = { ajouts: [], statuts: {}, corrections: [] };
  private fiche: FicheCamera | null = null;
  private inscription = false;
  /** Ajout quand elle est nulle, sinon la caméra qu'on corrige. */
  private corrigee: FicheCamera | null = null;
  private type: TypeCamera = "fixe";
  /** Le lieu visé. Il ne change que si on bouge la carte, pas quand la feuille change de taille. */
  private point: LonLat = [0, 0];
  private deplacee = false;
  private depart: Saisie | null = null;
  /** Change à chaque entrée ou sortie : une réponse demandée par le compte d'avant est ignorée. */
  private epoque = 0;
  /** Heure du dernier téléchargement réussi des contributions, 0 si aucun. */
  private chargeA = 0;
  private enReprise = false;
  private desarmer: (() => void)[] = [];

  constructor(private publique: Paquet, private ville: Ville, private atlas: Atlas, private carte: Carte, private hote: Hote) {
    if (!COMPTES_OUVERTS) return;
    $("espace-membre").hidden = false;
    this.brancher();
    $("membres-absents").addEventListener("click", () => void this.reprendre());
    addEventListener("online", () => void this.reprendre());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && Date.now() - this.chargeA > PERIMEES_MS) void this.reprendre();
    });
    void this.reprendre();
  }

  private brancher(): void {
    $("fiche-connexion").addEventListener("click", () => this.ouvrirCompte());
    $("compte-autre").addEventListener("click", () => {
      this.inscription = !this.inscription;
      this.dessinerCompte();
    });
    $<HTMLFormElement>("compte-formulaire").addEventListener("submit", (e) => {
      e.preventDefault();
      void this.entrer();
    });
    $("compte-sortir").addEventListener("click", () => this.agir($("compte-sortir"), async (s) => {
      await s.deconnecter();
      this.oublier();
    }));
    this.enDeuxTemps($("compte-supprimer"), "Vraiment supprimer ?", () => this.agir($("compte-supprimer"), async (s) => {
      await s.supprimerCompte();
      this.oublier();
      this.hote.avertir("Ton compte est supprimé, avec tes votes, tes commentaires et tes photos.");
    }));
    $("compte-inviter").addEventListener("click", () => this.agir($("compte-inviter"), async (s) => {
      $("invitation").textContent = await s.inviter(1, 7);
      $("invitation-bloc").hidden = false;
    }));
    $("compte-moderation").addEventListener("click", () => void this.ouvrirModeration());
    $<HTMLFormElement>("membre-formulaire").addEventListener("submit", (e) => {
      e.preventDefault();
      void this.changerMembre();
    });

    $("vote-oui").addEventListener("click", () => this.voter(true));
    $("vote-non").addEventListener("click", () => this.voter(false));
    $("aimer").addEventListener("click", () => this.agir($("aimer"), async (s) => {
      await s.aimer(this.fiche!.camera.id, $("aimer").getAttribute("aria-pressed") !== "true");
      await this.relireFiche();
    }));
    this.enDeuxTemps($("fiche-retirer"), "Vraiment ?", () => this.agir($("fiche-retirer"), async (s) => {
      if (!this.dire(await s.moderer("camera", this.fiche!.camera.id, "retiree"), "Caméra retirée pour tous les membres.")) return;
      await this.actualiser();
      this.hote.montrer("accueil");
    }));
    $("corriger").addEventListener("click", () => void this.ouvrirAjout(this.fiche));
    $<HTMLInputElement>("fiche-photo").addEventListener("change", () => void this.envoyerPhoto(this.fiche!.camera.id, $<HTMLInputElement>("fiche-photo")));
    $<HTMLFormElement>("commenter").addEventListener("submit", (e) => {
      e.preventDefault();
      const champ = $<HTMLInputElement>("commentaire");
      if (!champ.value.trim()) return;
      void this.agir($("commenter-envoyer"), async (s) => {
        if (this.dire(await s.commenter(this.fiche!.camera.id, champ.value))) champ.value = "";
        await this.relireFiche();
      });
    });

    $("ajouter").addEventListener("click", () => void this.ouvrirAjout(null));
    document.querySelectorAll<HTMLElement>("#ajout-types [data-type]").forEach((b) =>
      b.addEventListener("click", () => this.choisirType(b.dataset.type as TypeCamera)));
    for (const id of ["ajout-direction", "ajout-ignoree"]) $(id).addEventListener("input", () => this.apercu());
    $("ajout-envoyer").addEventListener("click", () => void this.envoyerAjout());
    this.carte.surDeplacement(() => {
      if (this.hote.vue() !== "ajout" || !this.depart) return;
      this.point = this.carte.vise();
      this.deplacee = true;
      this.apercu();
    });
  }

  // ——— Session ———

  private async reprendre(): Promise<void> {
    if (this.enReprise || !dejaConnecte()) return;
    this.enReprise = true;
    this.dessinerCompte();
    const { epoque } = this;
    try {
      this.serveur ??= await Serveur.ouvrir();
      const profil = await this.serveur.profil();
      if (epoque !== this.epoque) return;
      if (profil) {
        this.profil = profil;
        this.dessinerCompte();
        await this.actualiser();
      } else {
        await this.serveur.deconnecter();
        this.oublier();
        this.hote.avertir("Ta session a expiré. Reconnecte-toi pour voir les ajouts des membres.");
      }
    } catch (e) {
      if (!(e instanceof ErreurServeur)) throw e;
      // La bibliothèque retient un échec un moment : le prochain essai part d'une connexion neuve.
      this.serveur?.fermer();
      this.serveur = null;
      if (epoque === this.epoque) this.hote.avertir("Le serveur des membres ne répond pas. La carte publique reste là, sans leurs ajouts.");
    } finally {
      this.enReprise = false;
      this.dessinerCompte();
    }
  }

  private oublier(): void {
    this.epoque++;
    this.chargeA = 0;
    this.profil = null;
    this.contributions = { ajouts: [], statuts: {}, corrections: [] };
    this.appliquer();
    this.dessinerCompte();
  }

  /** Télécharge ce qu'ont fait les membres et le fond dans la carte. */
  private async actualiser(): Promise<void> {
    const { epoque } = this;
    const recues = await this.serveur!.contributions();
    await this.chargerBatiments(recues);
    if (epoque !== this.epoque) return;
    this.contributions = recues;
    this.chargeA = Date.now();
    this.appliquer();
    this.dessinerCompte();
  }

  /** Les villes affichées ont changé. */
  async changerPublique(publique: Paquet): Promise<void> {
    this.publique = publique;
    await this.chargerBatiments(this.contributions);
    if (this.publique === publique) this.appliquer();
  }

  private appliquer(): void {
    const siennes = deLaVille(this.contributions, { releve: relever(this.publique) });
    this.ville = preparer(fusionner(this.publique, siennes, (lieu) => this.atlas.batiments(villeProche(lieu))));
    this.hote.changerVille(this.ville);
  }

  /** Les murs des villes affichées où des membres ont ajouté ou corrigé une caméra. */
  private async chargerBatiments(c: Contributions): Promise<void> {
    const releve = relever(this.publique);
    const points = new Map(this.publique.cameras.features.map((f) => [f.properties.id, f.geometry.coordinates as LonLat]));
    const lieux = [...c.ajouts.map(({ lon, lat }): LonLat => [lon, lat]), ...c.corrections.flatMap(({ camera }) => (points.has(camera) ? [points.get(camera)!] : []))];
    const villes = new Set(lieux.filter((lieu) => dansLaVille({ releve }, lieu)).map(villeProche));
    await Promise.all([...villes].map((nom) => this.atlas.chargerBatiments(nom)));
  }

  /** Une action à la fois par bouton, et toute panne se dit. */
  private async agir(b: HTMLElement, action: (s: Serveur) => Promise<void>): Promise<void> {
    if (b.getAttribute("aria-busy")) return;
    b.setAttribute("aria-busy", "true");
    try {
      this.serveur ??= await Serveur.ouvrir();
      await action(this.serveur);
    } catch (e) {
      if (!(e instanceof ErreurServeur)) throw e;
      this.hote.avertir(textes.SERVEUR[e.raison]);
      if (e.raison === "acces" && this.profil) {
        this.oublier();
        this.hote.montrer("compte");
      }
    } finally {
      b.removeAttribute("aria-busy");
    }
  }

  /** Vrai si l'action a réussi ; sinon explique le refus. */
  private dire(resultat: string, succes?: string): boolean {
    if (resultat !== "ok") this.hote.avertir(textes.REFUS[resultat] ?? textes.SERVEUR.reseau);
    else if (succes) this.hote.avertir(succes);
    return resultat === "ok";
  }

  /** Un premier appui prévient, le second agit. */
  private enDeuxTemps(b: HTMLElement, question: string, action: () => void): void {
    const contenu = [...b.childNodes];
    let minuterie = 0;
    const revenir = () => {
      clearTimeout(minuterie);
      b.replaceChildren(...contenu);
      delete b.dataset.arme;
    };
    this.desarmer.push(revenir);
    b.addEventListener("click", () => {
      if (b.dataset.arme) {
        revenir();
        action();
        return;
      }
      b.dataset.arme = "oui";
      b.textContent = question;
      minuterie = window.setTimeout(revenir, 5000);
    });
  }

  // ——— Compte ———

  ouvrirCompte(): void {
    if (!COMPTES_OUVERTS) return this.hote.montrer("compte");
    if (!this.chargeA) void this.reprendre();
    this.dessinerCompte();
    this.hote.montrer("compte");
  }

  private dessinerCompte(): void {
    const { profil, inscription } = this;
    const absents = !this.chargeA && dejaConnecte();
    $("membres-absents").hidden = !absents;
    $("membres-absents").textContent = this.enReprise ? "Chargement des ajouts des membres…" : "Sans les ajouts des membres. Réessayer";
    const moderateur = profil !== null && profil.role !== "utilisateur";
    $("ajouter").hidden = !profil;
    $("compte-connecte").hidden = !profil;
    // Une session existe mais le serveur se tait : pas de formulaire, on n'est pas déconnecté.
    const attend = !profil && absents;
    $("compte-formulaire").hidden = profil !== null || attend;
    $("invitation-bloc").hidden = true;
    for (const id of ["compte-moderation", "compte-inviter", "membre-formulaire"]) $(id).hidden = !moderateur;
    $("compte-titre").textContent = profil ? `Salut ${profil.pseudo}` : "Moi";
    $("compte-sous").textContent = profil
      ? `${{ utilisateur: "Membre", moderateur: "Modérateur", admin: "Administrateur" }[profil.role]} · caméras ajoutées par les membres : ${this.contributions.ajouts.length}`
      : "Réglages, aide et espace membre.";
    $("membre-titre").textContent = profil ? "Espace membre" : attend ? "Un instant…" : inscription ? "Créer un compte" : "Se connecter";
    $("membre-sous").hidden = profil !== null;
    $("membre-sous").textContent = attend
      ? "Le serveur des membres n'a pas encore répondu. Tu restes connecté."
      : inscription
        ? "Il faut un code d'invitation. Aucun e-mail n'est demandé : note bien ton mot de passe."
        : "Pour ajouter des caméras, voter et commenter. La carte marche aussi sans compte.";
    $("compte-code-champ").hidden = !inscription;
    $<HTMLInputElement>("compte-code").required = inscription;
    const passe = $<HTMLInputElement>("compte-passe");
    passe.autocomplete = inscription ? "new-password" : "current-password";
    passe.minLength = inscription ? 10 : 1;
    $("compte-entrer").textContent = inscription ? "Créer mon compte" : "Me connecter";
    $("compte-autre").textContent = inscription ? "J'ai déjà un compte" : "J'ai un code d'invitation";
  }

  private async entrer(): Promise<void> {
    const [code, pseudo, passe] = ["compte-code", "compte-pseudo", "compte-passe"].map((id) => $<HTMLInputElement>(id));
    await this.agir($("compte-entrer"), async (s) => {
      if (this.inscription) await s.inscrire(code.value, pseudo.value, passe.value);
      else await s.connecter(pseudo.value, passe.value);
      code.value = passe.value = "";
      const profil = await s.profil();
      if (!profil) {
        await s.deconnecter();
        throw new ErreurServeur("acces");
      }
      this.epoque++;
      this.profil = profil;
      this.inscription = false;
      this.dessinerCompte();
      await this.actualiser();
      $("compte-titre").focus({ preventScroll: true });
    });
  }

  private async changerMembre(): Promise<void> {
    const pseudo = $<HTMLInputElement>("membre-pseudo");
    const decision = $<HTMLSelectElement>("membre-decision").value;
    await this.agir($("membre-envoyer"), async (s) => {
      if (this.dire(await s.moderer("compte", pseudo.value.trim(), decision), `C'est fait pour ${pseudo.value.trim()}.`)) pseudo.value = "";
    });
  }

  // ——— Fiche d'une caméra ———

  /** Appelé à chaque ouverture de fiche. */
  surFiche(fiche: FicheCamera): void {
    // Rien de ce qu'on préparait pour une autre caméra ne doit tomber sur celle-ci.
    this.repartir();
    this.fiche = fiche;
    $("fiche-membres").hidden = true;
    $("fiche-connexion").hidden = !COMPTES_OUVERTS || this.profil !== null;
    if (this.profil) void this.relireFiche();
  }

  private repartir(): void {
    for (const revenir of this.desarmer) revenir();
    for (const id of ["commentaire", "fiche-photo", "ajout-photo"]) $<HTMLInputElement>(id).value = "";
  }

  /** La fiche affichée a changé sur place : une correction partira de son état actuel. */
  surFicheRelue(fiche: FicheCamera): void {
    this.fiche = fiche;
  }

  private async relireFiche(): Promise<void> {
    const { fiche, serveur } = this;
    if (!fiche || !serveur) return;
    try {
      const f = await serveur.fiche(fiche.camera.id);
      const photos = await serveur.adressesPhotos(f.photos);
      if (this.fiche?.camera.id === fiche.camera.id) this.dessinerFiche(f, photos, fiche);
    } catch (e) {
      if (!(e instanceof ErreurServeur)) throw e;
      this.hote.avertir(textes.SERVEUR[e.raison]);
    }
  }

  private dessinerFiche(f: FicheMembres, photos: string[], { camera, point }: FicheCamera): void {
    $("fiche-membres").hidden = false;
    $("vote-compte").textContent = textes.votes(f.oui, f.non);
    $("vote-boutons").hidden = f.a_moi || f.a_vote;
    $("vote-aide").textContent = f.a_moi ? "C'est toi qui l'as ajoutée : aux autres de confirmer." : f.a_vote ? "Tu as voté ce mois-ci." : "Il faut être à moins de 20 m. Ta position sert à le vérifier, elle n'est pas gardée.";
    $("fiche-retirer").hidden = this.profil?.role === "utilisateur";
    $("aimer").setAttribute("aria-pressed", String(f.j_aime));
    $("aimes").textContent = String(f.aimes);
    $("propositions").replaceChildren(...f.propositions.map((p) => {
      const li = element("div", "", "attente");
      li.append(element("h3", "Correction proposée"), element("p", `${textes.correction(p, camera, point)} ${p.confirmations} confirmation${p.confirmations > 1 ? "s" : ""} sur 2.`));
      if (!p.a_moi) {
        const ligne = element("div", "", "ligne");
        ligne.append(bouton("C'est juste", "bouton bleu", (b) => this.surPlace(b, (s, ici) => s.confirmer(p.id, ici), "Merci, c'est confirmé.")));
        li.append(ligne);
      }
      return li;
    }));
    $("photos").replaceChildren(...photos.map((src) => {
      const img = element("img");
      img.src = src;
      img.alt = "Photo de la caméra";
      img.loading = "lazy";
      return img;
    }));
    $("commentaires").replaceChildren(...f.commentaires.map((c) => {
      const p = element("div", "", "commentaire");
      const date = element("time", textes.ilYA(c.le, Date.now()));
      date.dateTime = c.le;
      const action = c.a_moi
        ? bouton("Retirer", "lien", (b) => this.agir(b, async (s) => { this.dire(await s.moderer("commentaire", c.id, "masquer")); await this.relireFiche(); }))
        : bouton("Signaler", "lien", (b) => this.agir(b, async (s) => { this.dire(await s.signaler(c.id), "Signalé. Un modérateur va regarder."); }));
      p.append(element("b", c.pseudo), date, action, element("p", c.texte));
      return p;
    }));
  }

  private voter(existe: boolean): void {
    const { camera } = this.fiche!;
    void this.surPlace($(existe ? "vote-oui" : "vote-non"), (s, ici) => s.voter(camera.id, existe, ici), "Vote compté.");
  }

  private surPlace(b: HTMLElement, action: (s: Serveur, ici: EtatPosition & { etat: "ok" }) => Promise<string>, succes: string): Promise<void> {
    return this.agir(b, async (s) => {
      const ici = await this.hote.position();
      if (ici.etat !== "ok") return this.hote.avertir(textes.positionIndisponible(ici));
      if (!this.dire(await action(s, ici), succes)) return;
      await this.actualiser();
      await this.relireFiche();
    });
  }

  private async envoyerPhoto(camera: string, champ: HTMLInputElement): Promise<void> {
    const fichier = champ.files?.[0];
    champ.value = "";
    if (!fichier) return;
    await this.agir(champ, async (s) => {
      const image = await reduire(fichier).catch(() => null);
      if (!image) return this.hote.avertir("Cette image ne peut pas être lue. Essaie avec une photo JPEG.");
      this.dire(await s.envoyerPhoto(camera, image), "Photo envoyée. Elle apparaîtra après validation.");
    });
  }

  // ——— Ajout et correction ———

  private async ouvrirAjout(fiche: FicheCamera | null): Promise<void> {
    this.repartir();
    // Tant que le nouveau lieu n'est pas choisi, rien à recentrer.
    this.depart = null;
    this.corrigee = fiche;
    $("ajout-titre").textContent = fiche ? "Corriger la caméra" : "Ajouter une caméra";
    $("ajout-sous").textContent = fiche
      ? "Bouge la carte si elle est mal placée. Deux membres devront confirmer sur place."
      : "Bouge la carte pour poser le viseur sur la caméra.";
    $("ajout-envoyer").textContent = fiche ? "Proposer la correction" : "Ajouter la caméra";
    $("ajout-photo-champ").hidden = fiche !== null;
    const direction = fiche?.camera.direction ?? null;
    $<HTMLInputElement>("ajout-direction").value = String(Math.round(direction ?? 0) % 360);
    $<HTMLInputElement>("ajout-ignoree").checked = fiche !== null && direction === null;
    this.remplirSupport(fiche?.camera.support ?? "");
    this.hote.montrer("ajout");
    this.choisirType(fiche?.camera.type ?? "fixe");
    this.hote.mesurer();
    // Si la carte volait encore vers « Ma position », on vise là où elle se pose.
    await this.carte.posee();
    if (this.hote.vue() !== "ajout" || this.corrigee !== fiche) return;
    this.point = fiche?.point ?? this.carte.vise();
    this.deplacee = false;
    this.depart = this.saisie();
    if (fiche) this.carte.viser(fiche.point);
    this.apercu();
    void this.atlas.chargerBatiments(villeProche(this.point)).then(() => this.hote.vue() === "ajout" && this.apercu());
  }

  /** Un appui sur la carte amène ce lieu sous le viseur. */
  viser(point: LonLat): void {
    this.point = point;
    this.deplacee = true;
    this.carte.viser(point);
    this.apercu();
  }

  recentrer(): void {
    if (this.hote.vue() === "ajout" && this.depart) this.carte.viser(this.point, 0);
  }

  private remplirSupport(valeur: string): void {
    const liste = $<HTMLSelectElement>("ajout-support");
    // Une valeur OSM hors de la liste est gardée telle quelle.
    liste.querySelector("[data-osm]")?.remove();
    if (valeur && ![...liste.options].some((o) => o.value === valeur)) {
      const o = element("option", valeur);
      o.value = valeur;
      o.dataset.osm = "";
      liste.append(o);
    }
    liste.value = valeur;
  }

  private choisirType(type: TypeCamera): void {
    this.type = type;
    document.querySelectorAll<HTMLElement>("#ajout-types [data-type]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.type === type)));
    // Les autres types voient tout autour, ou tournent : leur direction ne change pas la zone.
    $("ajout-orientation").hidden = type !== "fixe";
    this.apercu();
  }

  private saisie(): Saisie {
    const connue = this.type === "fixe" && !$<HTMLInputElement>("ajout-ignoree").checked;
    return {
      type: this.type,
      direction: connue ? $<HTMLInputElement>("ajout-direction").valueAsNumber : null,
      support: $<HTMLSelectElement>("ajout-support").value || null,
      point: this.point,
    };
  }

  private apercu(): void {
    // Le lieu visé n'est pas encore choisi.
    if (!this.depart) return;
    const { type, direction, point } = this.saisie();
    $<HTMLInputElement>("ajout-direction").disabled = $<HTMLInputElement>("ajout-ignoree").checked;
    $("ajout-degres").textContent = direction === null ? "?" : `${direction}°`;
    $("ajout-cone").setAttribute("transform", `rotate(${direction ?? 0})`);
    const camera = { id: "apercu", type, direction } as Camera;
    this.carte.apercu(zoneDe(camera, point, this.atlas.batiments(villeProche(point)) ?? SANS_BATIMENTS));
  }

  private async envoyerAjout(): Promise<void> {
    if (!this.depart) return;
    const saisie = this.saisie();
    if (!dansLaVille(this.ville, saisie.point)) return this.hote.avertir(textes.REFUS.hors_ville);
    const { corrigee } = this;
    await this.agir($("ajout-envoyer"), async (s) => {
      let id = corrigee?.camera.id;
      if (corrigee) {
        const change = textes.changements(saisie, this.depart!, this.deplacee);
        if (!change) return this.hote.avertir("Rien n'a changé : modifie le type, la direction ou la place.");
        if (!this.dire(await s.corriger(corrigee.camera.id, change), "Correction proposée. Elle s'appliquera après 2 confirmations.")) return;
      } else {
        const r = await s.ajouter(saisie);
        if (!this.dire(r.resultat, "Caméra ajoutée. Les trajets en tiennent déjà compte.")) return;
        id = r.id!;
        const champ = $<HTMLInputElement>("ajout-photo");
        if (champ.files?.length) await this.envoyerPhoto(id, champ);
      }
      await this.actualiser();
      const fiche = this.ville.fiches.get(id!);
      if (fiche && this.hote.vue() === "ajout") this.hote.ouvrirFiche(fiche);
    });
  }

  // ——— Modération ———

  private async ouvrirModeration(): Promise<void> {
    await this.agir($("compte-moderation"), async (s) => {
      await this.dessinerModeration(s);
      this.hote.montrer("moderation");
    });
  }

  private async dessinerModeration(s: Serveur): Promise<void> {
    const file = await s.file();
    const adresses = new Map<string, string>();
    for (const { chemin } of file.photos) for (const a of await s.adressesPhotos([chemin])) adresses.set(chemin, a);
    const par = (pseudo: string | null) => `par ${pseudo ?? "un ancien membre"}`;
    const lieu = (id: string) => this.ville.fiches.get(id);

    const carte = (titre: string, texte: string, camera: string, decisions: [string, string, () => Promise<string>][]) => {
      const e = element("article", "", "attente");
      e.append(element("h3", titre), element("p", texte));
      const ligne = element("div", "", "ligne");
      for (const [nom, classe, decider] of decisions) {
        ligne.append(bouton(nom, `bouton ${classe}`, (b) => this.agir(b, async (serveur) => {
          this.dire(await decider());
          await this.actualiser();
          await this.dessinerModeration(serveur);
        })));
      }
      if (lieu(camera)) ligne.prepend(bouton("Voir", "bouton contour", () => this.hote.ouvrirFiche(lieu(camera)!)));
      e.append(ligne);
      return e;
    };

    const enAttente = file.photos.length + file.cameras.length + file.propositions.length + file.commentaires.length;
    const attentes: HTMLElement[] = [
      ...file.photos.map((p) => {
        const e = carte("Photo", `Envoyée ${par(p.pseudo)}. Refuse-la si on y reconnaît quelqu'un ou une plaque.`, p.camera, [
          ["Valider", "bleu", () => s.moderer("photo", p.id, "valider")],
          ["Refuser", "detruire", () => s.refuserPhoto(p.id, p.chemin)],
        ]);
        const src = adresses.get(p.chemin);
        if (src) {
          const img = element("img");
          img.src = src;
          img.alt = "Photo à valider";
          e.querySelector("p")!.after(img);
        }
        return e;
      }),
      ...file.cameras.map((c) => carte("Nouvelle caméra", `${textes.typeCamera(c as unknown as Camera)}, ajoutée ${par(c.pseudo)}. ${textes.votes(c.oui, c.non)}`, c.id, [
        ["Valider", "bleu", () => s.moderer("camera", c.id, "verifiee")],
        ["Retirer", "detruire", () => s.moderer("camera", c.id, "retiree")],
      ])),
      ...file.propositions.map((p: Proposition & { camera: string; pseudo: string | null }) =>
        carte("Correction", `${textes.correction(p, lieu(p.camera)?.camera ?? null, lieu(p.camera)?.point)} Proposée ${par(p.pseudo)}, ${p.confirmations} sur 2 sur place.`, p.camera, [
          ["Appliquer", "bleu", () => s.moderer("proposition", p.id, "accepter")],
          ["Rejeter", "detruire", () => s.moderer("proposition", p.id, "refuser")],
        ])),
      ...file.commentaires.map((c) => carte("Commentaire signalé", `${c.pseudo} : « ${c.texte} »`, c.camera, [
        ["Garder", "bleu", () => s.moderer("commentaire", c.id, "retablir")],
        ["Masquer", "detruire", () => s.moderer("commentaire", c.id, "masquer")],
      ])),
    ];
    const cachees = file.cachees.map((c) => {
      const pourquoi = c.par_moderateur ? "par un modérateur" : "par les votes";
      const e = carte(c.statut === "retiree" ? "Retirée" : "Masquée", `${pourquoi[0].toUpperCase()}${pourquoi.slice(1)}. ${textes.votes(c.oui, c.non)} Elle ne compte plus comme filmant.`, c.id, [
        // Une décision s'annule et rend la main aux votes ; un vote se contredit par une décision.
        ["Rétablir", "bleu", () => s.moderer("camera", c.id, c.par_moderateur ? "votes" : "verifiee")],
      ]);
      if (dansLaVille(this.ville, [c.lon, c.lat])) e.querySelector(".ligne")!.prepend(bouton("Voir", "bouton contour", () => this.carte.cadrer([[c.lon, c.lat]])));
      return e;
    });
    const appliquees = file.appliquees.map((p) =>
      carte("Correction appliquée", `${textes.correction(p, null)} Proposée ${par(p.pseudo)}.`, p.camera, [
        ["Annuler", "detruire", () => s.moderer("proposition", p.id, "annuler")],
      ]));
    const revenir = [...cachees, ...appliquees];
    if (revenir.length) attentes.push(element("h3", "Pour revenir en arrière", "intertitre"), ...revenir);
    $("moderation-sous").textContent = enAttente ? `${enAttente} en attente` : "Rien en attente.";
    $("attentes").replaceChildren(...attentes);
  }
}
