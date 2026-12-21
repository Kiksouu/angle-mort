// Dans l'app installée sur un téléphone, la position vient du système et non du navigateur :
// l'autorisation n'est demandée qu'une fois, au nom d'Angle Mort.
type Erreur = { code?: string };

interface GeolocalisationNative {
  watchPosition(o: PositionOptions, cb: (p: GeolocationPosition | null, e?: Erreur) => void): Promise<string>;
  clearWatch(o: { id: string }): Promise<void>;
  getCurrentPosition(o: PositionOptions): Promise<GeolocationPosition>;
}

export interface Fenetre {
  navigator?: { geolocation?: Geolocation };
  Capacitor?: { isNativePlatform(): boolean; Plugins: { Geolocation?: GeolocalisationNative } };
}

const REFUS = ["OS-PLUG-GLOC-0003", "OS-PLUG-GLOC-0008", "OS-PLUG-GLOC-0009"];
const traduire = (e?: Erreur) => ({ code: REFUS.includes(e?.code ?? "") ? 1 : 2 }) as GeolocationPositionError;

export function geolocalisation(fenetre: Fenetre): Geolocation | undefined {
  const natif = fenetre.Capacitor?.isNativePlatform() ? fenetre.Capacitor.Plugins.Geolocation : undefined;
  if (!natif) return fenetre.navigator?.geolocation;
  const suivis: Promise<string | undefined>[] = [];
  return {
    watchPosition(ok, ko, options = {}) {
      const suivi = Promise.resolve(natif.watchPosition(options, (p, e) => (p ? ok(p) : ko?.(traduire(e)))));
      return suivis.push(suivi.catch((e) => void ko?.(traduire(e)))) - 1;
    },
    clearWatch: (n) => void suivis[n]?.then((id) => (id ? natif.clearWatch({ id }) : undefined)),
    getCurrentPosition: (ok, ko, options = {}) => void natif.getCurrentPosition(options).then(ok, (e) => ko?.(traduire(e))),
  };
}
