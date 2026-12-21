// Essai de l'app construite dans un vrai Chrome, sans écran.
// node outils/essai.mjs <adresse de l'app> <dossier des captures>
import { pause, hotes, erreurs, cdp, js, jusque, etre, fermer, visible, texte, clic, taper, toucher, taille, photo, verifier, ouvrir, url, fermerChrome } from "./chrome.mjs";

try {
  const GRENETTE = [5.7277, 45.1907];

  for (const [l, h] of [[390, 844], [1440, 900]]) {
    await ouvrir(l, h, GRENETTE);
    await photo("1-accueil");
    await clic("ma-position");
    await jusque(visible("accueil-chiffres"), "position");
    verifier(/Autour de toi/.test(await texte("vue-accueil")), `${taille()} accueil : ${await texte("accueil-chiffres")}`);
    await photo("2-position");

    await clic("chercher");
    await taper("notre dame");
    await jusque(`document.querySelectorAll("#lieux button").length > 0`, "résultats");
    verifier(true, `${taille()} recherche : ${await texte("lieux")}`);
    await photo("3-recherche");
    await js(`document.querySelector("#lieux button").click()`);
    await jusque(visible("trajet-resultat"), "trajet");
    verifier(/\d+ min/.test(await texte("t-duree")), `${taille()} trajet : ${await texte("vue-itineraire")}`);
    await photo("4-itineraire");
    const avant = await js(`parseFloat(document.getElementById("t-filme").textContent.replace(",", "."))`);
    await js(`{ const c = document.getElementById("discretion"); c.value = 100; c.dispatchEvent(new Event("input")); }`);
    await pause(1200);
    const apres = await js(`parseFloat(document.getElementById("t-filme").textContent.replace(",", "."))`);
    verifier(apres <= avant, `${taille()} curseur vers discret : ${avant} puis ${apres} m filmés`);
    await js(`document.querySelector("#vue-itineraire [data-fermer]").click()`);

    await clic("mode-placer");
    await jusque(visible("vue-placer"), "où me placer");
    verifier(/[Hh]ors champ/.test(await texte("placer-titre")), `${taille()} placer : ${await texte("vue-placer")}`);
    await photo("5-placer");
    await js(`document.querySelector("#vue-placer [data-fermer]").click()`);

    await clic("calcul");
    await jusque(visible("vue-fiche"), "fiche");
    verifier(true, `${taille()} fiche : ${await texte("vue-fiche")}`);
    await photo("6-calcul");
    await js(`document.querySelector("#vue-fiche [data-fermer]").click()`);
    await clic("vue3d");
    await photo("7-3d");
  }

  // Les pièges relevés en relecture : position imprécise, qui bouge, qui tarde, zone non relevée.
  await ouvrir(390, 844, [5.743852, 45.184544, 2000]);
  await clic("mode-placer");
  await jusque(visible("vue-choix"), "position imprécise");
  verifier(/2000 m/.test(await texte("vue-choix")), `imprécise : ${await texte("choix-sous")}`);

  await ouvrir(390, 844, GRENETTE);
  await clic("mode-placer");
  await jusque(visible("vue-placer"), "placer");
  const avantDeBouger = await texte("placer-titre");
  await etre(5.7270, 45.1908);
  await jusque(`document.getElementById("placer-titre").innerText !== ${JSON.stringify(avantDeBouger)}`, "« hors champ » suit la marche");
  verifier(/Hors champ à|toute proche/.test(await texte("placer-titre")), `en marchant : « ${avantDeBouger} » puis « ${await texte("placer-titre")} »`);
  if (await js(visible("placer-aller"))) {
    await clic("placer-aller");
    await jusque(visible("vue-itineraire"), "y aller");
    verifier(await js(visible("trajet-resultat")), `y aller : ${await texte("t-longueur")}`);
    await photo("10-y-aller");
  }

  // Le trajet repart d'où l'on est, pas d'où l'on était.
  await ouvrir(390, 844, GRENETTE);
  const allerA = async (nom) => {
    await taper(nom);
    await jusque(`document.querySelectorAll("#lieux button").length > 0`, "résultats");
    await js(`document.querySelector("#lieux button").click()`);
    await jusque(visible("trajet-resultat"), "trajet");
    return texte("t-longueur");
  };
  await clic("chercher");
  const pres = await allerA("notre dame");
  await etre(5.7580, 45.1800);
  await pause(1500);
  await clic("bout-arrivee");
  const loin = await allerA("notre dame");
  verifier(/km/.test(loin), `départ « Ma position » relu : ${pres} puis ${loin}`);

  // Une réponse du GPS qui arrive trop tard ne prend pas la place de l'écran ouvert.
  await ouvrir(390, 844, GRENETTE);
  await js(`navigator.geolocation.watchPosition = (ok) => { window.repondre = () => ok({ coords: { longitude: ${GRENETTE[0]}, latitude: ${GRENETTE[1]}, accuracy: 8 } }); return 1; }`);
  await clic("mode-placer");
  await jusque(visible("vue-attente"), "écran d'attente");
  await photo("14-attente");
  await clic("calcul");
  await js(`window.repondre()`);
  await pause(300);
  verifier(await js(visible("vue-fiche")), "réponse tardive du GPS : la fiche reste ouverte");

  await ouvrir(390, 844, [5.7365, 45.2035]);
  await clic("mode-placer");
  await jusque(visible("vue-placer"), "placer hors contour");
  verifier(/en dehors/.test(await texte("placer-titre")), `147 m après la limite : ${await texte("placer-titre")}`);
  await photo("11-hors-contour");

  for (const [l, h] of [[667, 375], [844, 390], [360, 640], [375, 553]]) {
    await ouvrir(l, h, GRENETTE);
    await clic("chercher");
    await taper("notre dame");
    await jusque(`document.querySelectorAll("#lieux button").length > 0`, "résultats");
    await photo("12-recherche");
    await js(`document.querySelector("#lieux button").click()`);
    await jusque(visible("trajet-resultat"), "trajet");
    await photo("13-itineraire");
    const caches = await js(`["chercher", "mode-itineraire", "mode-placer", "calcul", "ma-position"].filter((id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !e?.closest("#" + id);
    }).join(", ")`);
    verifier(!caches, `${taille()} boutons atteignables${caches ? `, sauf ${caches}` : ""}`);
  }

  await ouvrir(390, 844, null);
  await clic("ma-position");
  await jusque(visible("avis"), "avis de refus");
  verifier(!/Touche la carte/.test(await texte("avis")), `refus à l'accueil : ${await texte("avis")}`);
  await clic("mode-placer");
  await jusque(visible("vue-choix"), "choix sur la carte");
  verifier(/refusée/.test(await texte("vue-choix")), `position refusée : ${await texte("vue-choix")}`);
  await photo("8-refusee");
  await toucher(190, 330);
  await jusque(visible("vue-placer"), "placer depuis la carte");
  verifier(true, `point touché : ${await texte("placer-titre")}`);

  await ouvrir(390, 844, [4.8357, 45.764]);
  await clic("ma-position");
  await jusque(`/dehors/.test(document.getElementById("accueil-titre").textContent)`, "hors de la ville");
  verifier(!/aucune/i.test(await texte("vue-accueil")), `à Lyon : ${await texte("accueil-titre")} ${await texte("accueil-sous")}`);

  verifier(erreurs.length === 0, `erreurs : ${erreurs.join(" | ") || "aucune"}`);
  const attendus = new Set([new URL(url).host, "tiles.openfreemap.org"]);
  verifier([...hotes].every((h) => attendus.has(h)), `hôtes contactés : ${[...hotes].join(", ")}`);

  await cdp("Network.setBlockedURLs", { urls: ["*/paquet/*"] });
  await cdp("Page.navigate", { url: "about:blank" });
  await cdp("Page.navigate", { url });
  await jusque(visible("reessayer"), "écran de panne");
  verifier(await js(`document.body.classList.contains("sans-carte")`), `panne : ${await texte("panne")}`);
  await photo("9-panne");
  await cdp("Network.setBlockedURLs", { urls: [] });
  await clic("reessayer");
  await jusque(`!document.body.classList.contains("sans-carte")`, "nouvel essai réussi");
  verifier(true, "réessayer relance l'app");
} catch (e) {
  verifier(false, e.message);
} finally {
  fermerChrome();
}
