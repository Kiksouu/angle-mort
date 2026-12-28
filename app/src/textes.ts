// Toutes les phrases qui dépendent des données.
import type { Etat } from "./alentours";
import { distance } from "./geo";
import { disparue, type Camera, type ErreurPaquet, type TypeCamera, type Zone } from "./paquet";
import type { ErreurTrajet, Trajet } from "./itineraire";
import type { HorsChamp } from "./placer";
import type { EtatPosition, PositionConnue } from "./position";
import type { Changements, ErreurServeur, Proposition, Saisie } from "./serveur";

export const PRECISION_CORRECTE_M = 50;

export const HORS_VILLE = "Tu es en dehors des villes affichées.";
export const HORS_VILLE_DETAIL = "L'app ne peut rien dire ici. Les villes se choisissent dans les filtres.";
export const villesManquantes = (noms: string[]): string =>
  `${noms.join(" et ")} : pas chargé. Vérifie ta connexion, puis touche « Y aller » dans les filtres.`;
export const AUCUN_ESPACE = "Aucun endroit public hors champ à proximité.";

export const TRAJET_IMPOSSIBLE: Record<ErreurTrajet["raison"], string> = {
  depart: "Le départ est hors de la zone relevée, ou trop loin d'une rue.",
  arrivee: "L'arrivée est hors de la zone relevée, ou trop loin d'une rue.",
  identiques: "Tu y es déjà.",
  sans_chemin: "Aucun chemin à pied trouvé entre ces deux points.",
};

export const PAQUET_ILLISIBLE: Record<ErreurPaquet["raison"], string> = {
  reseau: "Les caméras n'ont pas pu être chargées. Vérifie ta connexion.",
  absent: "Les caméras de cette ville ne sont pas encore en ligne. Réessaie plus tard.",
  format: "Les données ont changé de format. Recharge la page pour mettre l'app à jour.",
  incomplet: "Les données reçues sont incomplètes. Réessaie dans quelques minutes.",
};

export function position(e: EtatPosition): string | null {
  if (e.etat === "ok") {
    return e.precisionM > PRECISION_CORRECTE_M ? `Position imprécise, à ${e.precisionM} m près.` : null;
  }
  return `Position ${e.etat === "refusee" ? "refusée" : "introuvable"}. Touche la carte pour choisir un point.`;
}

/** Quand la carte ne sert pas à choisir un point : dire quoi faire à la place. */
export const positionIndisponible = ({ etat }: Exclude<EtatPosition, PositionConnue>): string =>
  etat === "refusee"
    ? "Position refusée. Autorise-la dans les réglages du navigateur."
    : "Position introuvable. Réessaie à ciel ouvert.";

export function horsChamp({ distanceM, confiance, declaree, incertain }: HorsChamp) {
  return {
    titre: incertain ? "Une zone filmée est toute proche" : distanceM < 1 ? "Tu es hors champ" : `Hors champ à ${Math.round(distanceM)} m`,
    sous: incertain
      ? "Ta position n'est pas assez précise pour trancher : vérifie sur la carte que tu es hors du rose."
      : "Aucune caméra connue ne voit ce point.",
    confiance: `Confiance ${confiance}`,
    detail: declaree
      ? "Une caméra signalée se trouve dans ce secteur, à un endroit que l'on ne connaît pas."
      : "Une caméra privée non relevée reste possible.",
  };
}

export function comparaison(trajet: Trajet, rapide: Trajet): string {
  const evite = Math.round(rapide.filmeM) - Math.round(trajet.filmeM);
  const minutes = trajet.minutes - rapide.minutes;
  if (evite <= 0 && minutes <= 0) return "C'est aussi le trajet le plus rapide.";
  const prix = minutes > 0 ? `pour ${minutes} min de plus` : "sans perdre de temps";
  return `${evite} m filmés de moins que le trajet rapide, ${prix}.`;
}

const TYPES: Record<Camera["type"], string> = {
  fixe: "Caméra fixe",
  dome: "Caméra dôme",
  rotative: "Caméra rotative",
  panoramique: "Caméra panoramique",
  inconnu: "Caméra de type inconnu",
};
/** « 3 caméras autorisées » ou « repérées » pour un emplacement approximatif : leurs types ne sont pas connus. */
export const typeCamera = (c: Camera): string => {
  if (c.confiance_position === "point") return TYPES[c.type];
  const { nombre = 1 } = c;
  const etat = c.source === "raa" ? "autorisée" : "repérée";
  return nombre === null ? `Caméras ${etat}s` : pluriel(nombre, `caméra ${etat}`, `caméras ${etat}s`);
};

const SOURCES: Record<Camera["source"], string> = {
  osm: "Relevée dans OpenStreetMap",
  raa: "Déclaration en préfecture",
  reperee: "Vue sur une photo ou citée par la presse",
  communaute: "Ajoutée par un utilisateur",
};
const STATUTS: Record<string, string> = { verifiee: " · vérifiée", a_confirmer: " · à confirmer" };
export const source = (c: Camera): string => {
  // Une caméra OSM que personne n'a votée n'a rien de particulier à dire.
  const statut = c.source === "communaute" || c.statut === "verifiee" ? STATUTS[c.statut] ?? "" : "";
  return SOURCES[c.source] + statut;
};

export const doute = (c: Camera): string | null =>
  [
    disparue(c) && "Peut-être disparue : relevée il y a longtemps, sa présence est à vérifier.",
    !c.exterieur_sur && "Peut-être à l'intérieur : la fiche OpenStreetMap ne le dit pas.",
  ].filter(Boolean).join(" ") || null;

export function origine(c: Camera, z: Zone | null, calibre: boolean): { titre: string; texte: string } {
  if (!z) {
    return {
      titre: "Emplacement approximatif",
      texte: c.nombre === null || (c.nombre ?? 1) > 1
        ? "On sait que des caméras sont signalées dans ce secteur, pas où elles sont posées. Aucune zone n'est tracée."
        : "On sait qu'une caméra est signalée dans ce secteur, pas où elle est posée. Aucune zone n'est tracée.",
    };
  }
  const reserve = calibre ? "" : " Ces valeurs sont estimées.";
  if (z.confiance === "modele" || z.confiance === "modele_et_direction") {
    const vue = z.angle_deg === null ? "elle peut voir tout autour" : `angle de ${z.angle_deg}°`;
    return { titre: "Zone d'après le modèle", texte: `Modèle de caméra connu : ${vue}, portée de ${z.portee_m} m.${reserve}` };
  }
  if (z.confiance === "type_et_direction") {
    const texte = `Elle regarde à ${Math.round(c.direction!)}°, avec un angle de ${z.angle_deg}° et une portée de ${z.portee_m} m.${reserve}`;
    return { titre: "Zone calculée", texte };
  }
  const pourquoi =
    c.type === "fixe" && c.direction !== null
      ? "La direction relevée est face à un mur, donc sans doute fausse."
      : "On ne sait pas vers où elle regarde.";
  return { titre: "Zone prudente", texte: `${pourquoi} L'app compte ${z.portee_m} m tout autour, par sécurité.${reserve}` };
}

export function details(c: Camera): [string, string][] {
  const adresse: [string, string][] = c.adresse ? [["Adresse", c.adresse]] : [];
  // Rien n'est connu de la pose : on nomme le lieu, et parfois combien de caméras.
  if (c.confiance_position === "site") {
    if (c.operateur) adresse.push(["Lieu", c.operateur]);
    if (c.nombre === null) adresse.push(["Nombre", "non précisé"]);
    return adresse;
  }
  return [
    ...adresse,
    ["Direction", c.direction === null ? "inconnue" : `${Math.round(c.direction)}°`],
    ["Support", c.support ?? "non renseigné"],
    ["Opérateur", c.operateur ?? "non renseigné"],
  ];
}

export function duree(minutes: number): string {
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

export const metres = (m: number): string => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);

export const dateDonnees = (iso: string): string =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

// ——— Membres ———

export const SERVEUR: Record<ErreurServeur["raison"], string> = {
  reseau: "Le serveur des membres ne répond pas. Réessaie dans un moment.",
  acces: "Ce compte n'a pas accès. Reconnecte-toi, ou demande à un modérateur.",
  identifiants: "Pseudo ou mot de passe incorrect.",
  trop_essais: "Trop d'essais. Attends quelques minutes.",
  code: "Ce code d'invitation est faux, déjà utilisé ou expiré.",
  pseudo: "Pseudo : 2 à 20 lettres, chiffres, tirets, sans accent ni espace.",
  pris: "Ce pseudo est déjà pris.",
};

/** Refus ordinaires renvoyés par les fonctions du serveur. */
export const REFUS: Record<string, string> = {
  loin: "Rapproche-toi : il faut être à moins de 20 m de la caméra.",
  imprecis: "Ta position n'est pas assez précise. Réessaie à ciel ouvert.",
  deja: "Tu l'as déjà fait.",
  auteur: "C'est ta propre contribution : aux autres de confirmer.",
  inconnue: "Cette caméra n'existe plus, ou n'est pas encore connue du serveur.",
  hors_ville: "Cet endroit est hors des villes affichées.",
  doublon: "Une caméra a déjà été ajoutée à cet endroit.",
  trop: "C'est beaucoup pour une journée. Reprends demain.",
  trop_loin: "C'est trop loin de la caméra. Ajoute plutôt une nouvelle caméra.",
  invalide: "Il manque quelque chose, ou c'est trop long.",
  interdit: "Tu n'as pas le droit de changer ce compte.",
  photo: "La photo n'est pas partie. Réessaie, ou attends demain si tu en as déjà envoyé beaucoup.",
};

export function votes(oui: number, non: number): string {
  if (!oui && !non) return "Personne n'a encore voté.";
  return `${oui} oui, ${non} non ces 3 derniers mois.`;
}

export function ilYA(iso: string, maintenant: number): string {
  const minutes = Math.max(0, Math.floor((maintenant - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  if (minutes < 1440) return `il y a ${Math.floor(minutes / 60)} h`;
  return `il y a ${Math.floor(minutes / 1440)} j`;
}

const TYPES_COURTS: Record<TypeCamera, string> = { fixe: "fixe", dome: "dôme", rotative: "rotative", panoramique: "panoramique", inconnu: "type inconnu" };

/** « Direction 40° → 95°. Déplacée de 12 m. » */
export function correction(p: Pick<Proposition, "type" | "direction" | "direction_inconnue" | "lon" | "lat" | "support">, camera: Camera | null, depuis?: [number, number]): string {
  const phrases: string[] = [];
  if (p.type) phrases.push(`Type : ${camera ? `${TYPES_COURTS[camera.type]} → ` : ""}${TYPES_COURTS[p.type]}.`);
  if (p.direction !== null || p.direction_inconnue) {
    const degres = (d: number | null) => (d === null ? "inconnue" : `${Math.round(d)}°`);
    phrases.push(`Direction : ${camera ? `${degres(camera.direction)} → ` : ""}${degres(p.direction)}.`);
  }
  if (p.lon !== null && p.lat !== null) phrases.push(depuis ? `Déplacée de ${metres(distance(depuis, [p.lon, p.lat]))}.` : "Emplacement déplacé.");
  if (p.support) phrases.push(`Support : ${p.support}.`);
  return phrases.join(" ");
}

/** Ce qui diffère de le formulaire de départ, null si rien. « deplacee » : l'utilisateur a bougé la carte. */
export function changements(s: Saisie, depart: Saisie, deplacee: boolean): Changements | null {
  const c: Changements = {};
  if (s.type !== depart.type) c.type = s.type;
  if (s.direction !== null && s.direction !== depart.direction) c.direction = s.direction;
  if (s.type === "fixe" && s.direction === null && depart.direction !== null) c.directionInconnue = true;
  if (s.support && s.support !== depart.support) c.support = s.support;
  if (deplacee && distance(s.point, depart.point) >= 1) c.point = s.point;
  return Object.keys(c).length ? c : null;
}

// ——— Témoin et alentours ———

const pluriel = (n: number, un: string, plusieurs = `${un}s`): string => `${n} ${n > 1 ? plusieurs : un}`;

/** Ce que dit le témoin en haut de la carte. */
export function temoin(etat: Etat, voient: number, proches: number, rayon: number): { titre: string; detail: string } {
  switch (etat) {
    case "filme":
      return { titre: "Filmé ici", detail: `${pluriel(voient, "caméra")} ${voient > 1 ? "te voient" : "te voit"}` };
    case "peut-etre":
      return { titre: "Peut-être filmé", detail: "Une zone est toute proche" };
    case "libre":
      return { titre: "Rien de connu ici", detail: proches ? `${pluriel(proches, "caméra")} à ${rayon} m` : `Aucune relevée à ${rayon} m` };
    case "dehors":
      return { titre: "Zone non relevée", detail: "L'app ne sait rien ici" };
  }
}

/** Ce qu'on sait d'un lieu touché sur la carte. */
export function etatLieu(etat: Etat, voient: number): [fort: string, suite: string] {
  switch (etat) {
    case "filme":
      return ["Filmé", ` par ${pluriel(voient, "caméra connue", "caméras connues")}.`];
    case "peut-etre":
    case "libre":
      return ["", "Aucune caméra connue ne voit ce point. Il peut y en avoir que personne n'a relevées."];
    case "dehors":
      return ["", HORS_VILLE_DETAIL];
  }
}
