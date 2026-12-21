// Le serveur des membres. Rien n'est contacté, ni même téléchargé, tant qu'on n'a pas de compte.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Contributions } from "./contributions";
import type { LonLat, TypeCamera } from "./paquet";
import type { PositionConnue } from "./position";

const URL_SERVEUR: string = import.meta.env.VITE_SUPABASE_URL ?? "";
/** Clé publique : elle identifie le projet et n'ouvre rien, chaque fonction vérifie le membre. */
const CLE: string = import.meta.env.VITE_SUPABASE_KEY ?? "";
const SESSION = "angle-mort-session";
const SILENCE_MS = 15_000;

/** Faux tant que l'app n'a pas de serveur : les comptes n'apparaissent pas. */
export const COMPTES_OUVERTS = URL_SERVEUR !== "" && CLE !== "";

export interface Profil {
  pseudo: string;
  role: "utilisateur" | "moderateur" | "admin";
}

export interface Commentaire {
  id: string;
  pseudo: string;
  texte: string;
  le: string;
  a_moi: boolean;
}

export interface Proposition {
  id: string;
  type: TypeCamera | null;
  direction: number | null;
  direction_inconnue: boolean;
  lon: number | null;
  lat: number | null;
  support: string | null;
  confirmations: number;
}

export interface FicheMembres {
  oui: number;
  non: number;
  a_moi: boolean;
  a_vote: boolean;
  aimes: number;
  j_aime: boolean;
  commentaires: Commentaire[];
  photos: string[];
  propositions: (Proposition & { a_moi: boolean })[];
}

export interface FileModeration {
  cameras: { id: string; lon: number; lat: number; type: TypeCamera; direction: number | null; support: string | null; pseudo: string | null; oui: number; non: number }[];
  propositions: (Proposition & { camera: string; pseudo: string | null })[];
  cachees: { id: string; statut: "masquee" | "retiree"; par_moderateur: boolean; lon: number; lat: number; oui: number; non: number }[];
  appliquees: (Omit<Proposition, "confirmations"> & { camera: string; pseudo: string | null })[];
  commentaires: { id: string; camera: string; texte: string; pseudo: string; signalements: number }[];
  photos: { id: string; camera: string; chemin: string; pseudo: string | null }[];
}

/** Une correction : seulement ce qui change. */
export interface Changements {
  type?: TypeCamera;
  direction?: number;
  directionInconnue?: true;
  support?: string;
  point?: LonLat;
}

export interface Saisie {
  type: TypeCamera;
  direction: number | null;
  support: string | null;
  point: LonLat;
}

export class ErreurServeur extends Error {
  constructor(readonly raison: "reseau" | "acces" | "identifiants" | "trop_essais" | "code" | "pseudo" | "pris") {
    super(`serveur : ${raison}`);
  }
}

export const adresse = (pseudo: string): string => `${pseudo.trim().toLowerCase()}@angle-mort.invalid`;

export function dejaConnecte(): boolean {
  try {
    return COMPTES_OUVERTS && localStorage.getItem(SESSION) !== null;
  } catch {
    return false;
  }
}

export class Serveur {
  private constructor(private client: SupabaseClient) {}

  static async ouvrir(): Promise<Serveur> {
    try {
      const { createClient } = await import("@supabase/supabase-js");
      const lire: typeof fetch = (url, o) => fetch(url, { ...o, signal: o?.signal ?? AbortSignal.timeout(SILENCE_MS) });
      return new Serveur(createClient(URL_SERVEUR, CLE, { auth: { storageKey: SESSION, detectSessionInUrl: false }, global: { fetch: lire } }));
    } catch {
      throw new ErreurServeur("reseau");
    }
  }

  fermer(): void {
    void this.client.auth.stopAutoRefresh();
  }

  // ——— Compte ———

  async connecter(pseudo: string, motDePasse: string): Promise<void> {
    const { error } = await this.client.auth.signInWithPassword({ email: adresse(pseudo), password: motDePasse });
    if (!error) return;
    throw new ErreurServeur(error.status === 400 ? "identifiants" : error.status === 429 ? "trop_essais" : "reseau");
  }

  async inscrire(code: string, pseudo: string, motDePasse: string): Promise<void> {
    const avis = await this.appeler<"ok" | "code" | "pseudo" | "pris">("verifier_invitation", { p_code: code, p_pseudo: pseudo.trim() });
    if (avis !== "ok") throw new ErreurServeur(avis);
    const { error } = await this.client.auth.signUp({
      email: adresse(pseudo),
      password: motDePasse,
      options: { data: { pseudo: pseudo.trim(), code } },
    });
    if (error) throw new ErreurServeur(error.status === 429 ? "trop_essais" : "reseau");
  }

  /** Identifiant du membre. Un serveur muet n'est pas une session finie : les deux ne se confondent jamais. */
  private async moi(): Promise<string> {
    const { data, error } = await this.client.auth.getSession();
    if (data.session) return data.session.user.id;
    throw new ErreurServeur(error && isAuthRetryableFetchError(error) ? "reseau" : "acces");
  }

  /** null : la session n'est plus valable, ou le compte est suspendu. */
  async profil(): Promise<Profil | null> {
    const p = await this.appeler<(Profil & { suspendu: boolean }) | null>("mon_profil").catch((e: ErreurServeur) => {
      if (e.raison === "acces") return null;
      throw e;
    });
    return p && !p.suspendu ? p : null;
  }

  async deconnecter(): Promise<void> {
    await this.client.auth.signOut({ scope: "local" });
  }

  async supprimerCompte(): Promise<void> {
    const dossier = await this.moi();
    const photos = this.client.storage.from("photos");
    const { data, error } = await photos.list(dossier, { limit: 1000 });
    if (error) throw new ErreurServeur("reseau");
    // Les photos d'abord : une fois le compte parti, plus personne n'aurait le droit de les effacer.
    if (data.length && (await photos.remove(data.map((f) => `${dossier}/${f.name}`))).error) throw new ErreurServeur("reseau");
    await this.appeler("supprimer_mon_compte");
    await this.deconnecter();
  }

  // ——— Caméras ———

  contributions = () => this.appeler<Contributions>("contributions");
  fiche = (camera: string) => this.appeler<FicheMembres>("fiche", { p_camera: camera });

  ajouter = ({ point: [p_lon, p_lat], type, direction, support }: Saisie) =>
    this.appeler<{ resultat: string; id?: string }>("ajouter_camera", { p_lon, p_lat, p_type: type, p_direction: direction, p_support: support });

  corriger = (camera: string, c: Changements) =>
    this.appeler<string>("proposer_correction", {
      p_camera: camera,
      p_type: c.type ?? null,
      p_direction: c.direction ?? null,
      p_direction_inconnue: c.directionInconnue ?? false,
      p_lon: c.point?.[0] ?? null,
      p_lat: c.point?.[1] ?? null,
      p_support: c.support ?? null,
    });

  voter = (camera: string, existe: boolean, ici: PositionConnue) =>
    this.appeler<string>("voter", { p_camera: camera, p_existe: existe, ...lieu(ici) });
  confirmer = (proposition: string, ici: PositionConnue) =>
    this.appeler<string>("confirmer_correction", { p_proposition: proposition, ...lieu(ici) });
  aimer = (camera: string, oui: boolean) => this.appeler<string>("aimer", { p_camera: camera, p_oui: oui });
  commenter = (camera: string, texte: string) => this.appeler<string>("commenter", { p_camera: camera, p_texte: texte });
  signaler = (commentaire: string) => this.appeler<string>("signaler", { p_commentaire: commentaire });

  async envoyerPhoto(camera: string, image: Blob): Promise<string> {
    const chemin = `${await this.moi()}/${crypto.randomUUID()}.jpg`;
    const { error } = await this.client.storage.from("photos").upload(chemin, image, { contentType: "image/jpeg" });
    if (error) return "photo";
    return this.appeler<string>("ajouter_photo", { p_camera: camera, p_chemin: chemin });
  }

  /** Adresses valables quelques minutes, seulement pour les photos qu'on a le droit de voir. */
  async adressesPhotos(chemins: string[]): Promise<string[]> {
    if (!chemins.length) return [];
    const { data } = await this.client.storage.from("photos").createSignedUrls(chemins, 300);
    return (data ?? []).flatMap((d) => d.signedUrl || []);
  }

  // ——— Modération ———

  file = () => this.appeler<FileModeration>("file_moderation");
  moderer = (objet: string, cible: string, decision: string) =>
    this.appeler<string>("moderer", { p_objet: objet, p_cible: cible, p_decision: decision });
  inviter = (usages: number, jours: number) => this.appeler<string>("creer_invitation", { p_usages: usages, p_jours: jours });

  async refuserPhoto(id: string, chemin: string): Promise<string> {
    const resultat = await this.moderer("photo", id, "refuser");
    if (resultat === "ok") await this.client.storage.from("photos").remove([chemin]);
    return resultat;
  }

  private async appeler<T>(fonction: string, args: object = {}): Promise<T> {
    if (fonction !== "verifier_invitation") await this.moi();
    const { data, error, status } = await this.client.rpc(fonction, args);
    if (!error) return data as T;
    throw new ErreurServeur(status === 401 || status === 403 || error.code === "42501" ? "acces" : "reseau");
  }
}

/** Même test que supabase-js, sans charger la bibliothèque avant d'en avoir besoin. */
const isAuthRetryableFetchError = (e: { name: string }) => e.name === "AuthRetryableFetchError";

const lieu = ({ point, precisionM }: PositionConnue) => ({ p_lon: point[0], p_lat: point[1], p_precision: precisionM });
