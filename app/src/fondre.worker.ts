import { fondre } from "./fondre";

// En un seul bloc : la page le passe au moteur de la carte par son adresse, sans avoir à relire 200 000 points.
self.onmessage = ({ data: { n, zones } }: MessageEvent<{ n: number; zones: Parameters<typeof fondre>[0] }>) =>
  postMessage({ n, surfaces: new Blob([JSON.stringify({ type: "FeatureCollection", features: fondre(zones) })], { type: "application/json" }) });
