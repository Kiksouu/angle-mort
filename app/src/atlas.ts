// Les paquets des villes, téléchargés une seule fois chacun.
import { adressePaquet, chargerPaquet, type Paquet } from "./paquet";
import { type NomVille, VILLES } from "./villes";
import { type Batiments, lireBatiments } from "./vision";

export class Atlas {
  private paquets = new Map<NomVille, Promise<Paquet>>();
  private murs = new Map<NomVille, Batiments>();

  constructor(private lire: typeof chargerPaquet = chargerPaquet) {}

  /** Un échec n'est pas retenu : la demande suivante réessaie. */
  charger(nom: NomVille, surProgres?: (part: number) => void): Promise<Paquet> {
    const deja = this.paquets.get(nom);
    if (deja) return deja;
    const paquet = this.lire(adressePaquet(VILLES[nom]), { surProgres });
    this.paquets.set(nom, paquet);
    paquet.catch(() => this.paquets.delete(nom));
    return paquet;
  }

  /** undefined tant qu'ils ne sont pas chargés. */
  batiments(nom: NomVille): Batiments | undefined {
    return this.murs.get(nom);
  }

  async chargerBatiments(nom: NomVille): Promise<void> {
    if (this.murs.has(nom)) return;
    try {
      const { manifest } = await this.charger(nom);
      const r = await fetch(`${adressePaquet(VILLES[nom])}/${manifest.version}/batiments.json`, { signal: AbortSignal.timeout(20_000) });
      if (r.ok) this.murs.set(nom, lireBatiments(await r.json()));
    } catch {
      // Sans eux, les zones ajoutées ne sont pas coupées par les murs : plus grandes, donc prudentes.
    }
  }
}
