// Position du téléphone. Elle reste dans l'app, et une position trop vieille n'est plus une position.
import { type Fenetre, geolocalisation } from "./natif";
import type { LonLat } from "./paquet";

export interface PositionConnue {
  etat: "ok";
  point: LonLat;
  precisionM: number;
}
export type EtatPosition = PositionConnue | { etat: "refusee" | "indisponible" };

const A_VERIFIER_MS = 20_000;
const PERIMEE_MS = 45_000;

export class Gps {
  /** La position, tant qu'elle est récente. */
  actuelle: PositionConnue | null = null;
  private recueA = 0;
  private attente: ((e: EtatPosition) => void)[] = [];
  private suivi: number | null = null;
  private veille: ReturnType<typeof setInterval> | undefined;
  private verifie = false;

  constructor(
    private prevenir: (e: EtatPosition) => void,
    private geo: Geolocation | undefined = geolocalisation(globalThis as Fenetre),
  ) {}

  /** Demande la position au premier besoin seulement, et la rend dès qu'elle est connue. */
  demander(): Promise<EtatPosition> {
    if (this.actuelle) return Promise.resolve(this.actuelle);
    const reponse = new Promise<EtatPosition>((rendre) => this.attente.push(rendre));
    if (!this.geo) this.perdre("indisponible");
    else if (this.suivi !== null) this.verifier();
    else {
      this.suivi = this.geo.watchPosition(this.recevoir, this.echouer, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20_000 });
      this.veille = setInterval(() => this.veiller(), 5000);
    }
    return reponse;
  }

  private recevoir = ({ coords }: GeolocationPosition): void => {
    this.recueA = Date.now();
    this.verifie = false;
    this.actuelle = { etat: "ok", point: [coords.longitude, coords.latitude], precisionM: Math.round(coords.accuracy) };
    this.annoncer(this.actuelle);
  };

  private echouer = ({ code }: GeolocationPositionError): void => {
    this.verifie = false;
    if (code === 1) this.perdre("refusee");
    // Une coupure passagère : la position récente reste bonne, la veille s'occupe de son âge.
    else if (!this.actuelle) this.perdre("indisponible");
  };

  /** Au réveil du téléphone aussi : la minuterie reprend et trouve une position trop vieille. */
  private veiller(): void {
    if (!this.actuelle) return;
    const age = Date.now() - this.recueA;
    if (age >= A_VERIFIER_MS) this.verifier();
    if (age >= PERIMEE_MS) {
      this.actuelle = null;
      this.annoncer({ etat: "indisponible" });
    }
  }

  // Un téléphone immobile peut ne plus rien envoyer : on lui redemande avant de conclure.
  private verifier(): void {
    if (this.verifie) return;
    this.verifie = true;
    this.geo!.getCurrentPosition(this.recevoir, this.echouer, { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 });
  }

  /** Arrête le suivi : la prochaine demande repartira de zéro, l'autorisation a pu changer. */
  private perdre(etat: "refusee" | "indisponible"): void {
    if (this.suivi !== null) this.geo!.clearWatch(this.suivi);
    clearInterval(this.veille);
    this.suivi = null;
    this.actuelle = null;
    this.annoncer({ etat });
  }

  private annoncer(e: EtatPosition): void {
    this.attente.splice(0).forEach((rendre) => rendre(e));
    this.prevenir(e);
  }
}
