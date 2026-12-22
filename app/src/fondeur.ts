// Fait fondre les zones à côté de la carte : le calcul dure plusieurs images, il la figerait.
import type { fondre } from "./fondre";

export class Fondeur {
  private ouvrier: Worker | null = null;
  private attentes = new Map<number, (s: Blob | null) => void>();
  private n = 0;

  constructor(private creer = () => new Worker(new URL("./fondre.worker.ts", import.meta.url), { type: "module" })) {}

  /** null si le calcul est impossible sur ce téléphone : les zones se dessinent alors une par une. */
  fondre(zones: Parameters<typeof fondre>[0]): Promise<Blob | null> {
    return new Promise((rendre) => {
      const n = ++this.n;
      this.attentes.set(n, rendre);
      try {
        this.ouvrier ??= this.embaucher();
        this.ouvrier.postMessage({ n, zones });
      } catch {
        this.abandonner();
      }
    });
  }

  private embaucher(): Worker {
    const ouvrier = this.creer();
    ouvrier.onmessage = ({ data }: MessageEvent<{ n: number; surfaces: Blob }>) => {
      this.attentes.get(data.n)?.(data.surfaces);
      this.attentes.delete(data.n);
    };
    ouvrier.onerror = () => this.abandonner();
    return ouvrier;
  }

  private abandonner(): void {
    this.ouvrier?.terminate();
    this.ouvrier = null;
    for (const rendre of this.attentes.values()) rendre(null);
    this.attentes.clear();
  }
}
