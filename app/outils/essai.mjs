// Essai de l'app construite dans un vrai Chrome, sans écran, par parties indépendantes.
// node outils/essai.mjs <adresse de l'app> <dossier des captures> <partie>
// Parties : telephone, ordinateur, pieges, retard, petits, refus, neuf, filtres, villes, acces, panne, membres. À lancer en parallèle.
import { pause, hotes, erreurs, cdp, js, jusque, etre, fermer, visible, texte, clic, taper, toucher, taille, photo, verifier, ouvrir, url, fermerChrome } from "./chrome.mjs";

const GRENETTE = [5.7277, 45.1907];
const FILME = [5.72605, 45.19000];

const principal = async (l, h) => {
    await ouvrir(l, h, GRENETTE);
    await photo("1-accueil");
    await clic("ma-position");
    await jusque(`document.getElementById("temoin").dataset.etat !== "inconnu"`, "position");
    verifier(/ici|filmé/i.test(await texte("temoin")), `${taille()} témoin : ${await texte("temoin")}`);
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
    await fermer("itineraire");

    await clic("mode-placer");
    await jusque(visible("vue-placer"), "hors champ");
    verifier(/[Hh]ors champ/.test(await texte("placer-titre")), `${taille()} placer : ${await texte("vue-placer")}`);
    await photo("5-placer");
    await js(`document.querySelector("#vue-placer [data-fermer]").click()`);

    await clic("nav-cameras");
    await jusque(`document.querySelectorAll("#voisines button").length > 0`, "liste");
    await js(`document.querySelector("#voisines button").click()`);
    await jusque(visible("vue-fiche"), "fiche");
    await clic("calcul");
    verifier(true, `${taille()} fiche : ${await texte("vue-fiche")}`);
    await photo("6-calcul");
    await clic("nav-carte");
    await clic("vue3d");
    await photo("7-3d");
};

/** Part de la carte, autour du centre, couverte d'un rose vif qui cache ce qu'il y a dessous. */
const roseVif = async () => {
  await pause(1500);
  const { data } = await cdp("Page.captureScreenshot", { format: "png" });
  return js(`(async () => {
    const image = await createImageBitmap(await (await fetch("data:image/png;base64,${data}")).blob());
    const c = new OffscreenCanvas(image.width, image.height).getContext("2d");
    c.drawImage(image, 0, 0);
    const [l, h] = [image.width, image.height], { data: d } = c.getImageData(l * 0.1, h * 0.2, l * 0.7, h * 0.4);
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 170 && d[i] - d[i + 1] > 90 && d[i + 2] > 90) n++;
    return Math.round((400 * n) / d.length);
  })()`);
};

/** Part de l'écran où l'on voit la carte. */
const carteVisible = () => js(`(() => { let n = 0, t = 0; for (let x = 6; x < innerWidth; x += 12) for (let y = 6; y < innerHeight; y += 12) { t++; if (document.elementFromPoint(x, y)?.closest(".maplibregl-canvas-container")) n++; } return Math.round((100 * n) / t); })()`);

/** Cibles trop petites, et textes trop pâles, parmi ce qui est affiché. */
const defauts = () => js(`(() => {
  const vu = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getClientRects().length > 0;
  const petites = [...document.querySelectorAll("button, select, input:not(.sr), label.pastille, a.bouton")].filter((e) => vu(e) && !e.closest(".maplibregl-control-container") && !e.matches(".segments input, #poignee"))
    .map((e) => [e, (e.matches("[type=checkbox]") ? e.closest("label, .reglage") : e).getBoundingClientRect()]).filter(([, r]) => r.width < 43.5 || r.height < 43.5)
    .map(([e, r]) => (e.id || e.textContent.trim().slice(0, 20)) + " " + Math.round(r.width) + "×" + Math.round(r.height));
  const toile = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgb = (c) => { toile.clearRect(0, 0, 1, 1); toile.fillStyle = c; toile.fillRect(0, 0, 1, 1); return [...toile.getImageData(0, 0, 1, 1).data]; };
  const lum = ([r, g, b]) => { const f = (x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const fond = (e) => { for (; e; e = e.parentElement) { if (e.id === "carte") return null; const c = rgb(getComputedStyle(e).backgroundColor); if (c[3] > 250) return c; const b = getComputedStyle(e, "::before"); if (e.matches(".menu [aria-current]")) return rgb(b.backgroundColor); } return null; };
  const pales = [];
  for (const e of document.querySelectorAll("body *")) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || e.closest("svg, .logo, .maplibregl-map, .sr, #panne") || !vu(e)) continue;
    const f = fond(e); if (!f) continue;
    const s = getComputedStyle(e), [x, y] = [lum(rgb(s.color)), lum(f)].sort((a, b) => b - a), k = (x + 0.05) / (y + 0.05), grand = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.6 && s.fontWeight >= 700);
    if (k < (grand ? 3 : 4.5)) pales.push(e.textContent.trim().slice(0, 24) + " " + k.toFixed(1));
  }
  const racine = document.scrollingElement;
  if (racine.scrollTop || document.body.scrollTop || Math.abs(document.getElementById("menu").getBoundingClientRect().bottom - innerHeight) > 1) petites.push("PAGE DÉCALÉE");
  return { petites, pales: [...new Set(pales)] };
})()`);

/** Glisser du doigt, d'un point à un autre. */
const glisser = async (x, y1, y2) => {
  const s = (type, y) => cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 });
  await s("mousePressed", y1);
  for (let k = 1; k <= 6; k++) { await s("mouseMoved", y1 + ((y2 - y1) * k) / 6); await pause(30); }
  await s("mouseReleased", y2);
  await pause(600);
};
const milieu = (id) => js(`(() => { const r = document.getElementById("${id}").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
const regler = async (cle, valeur) => { await js(`document.querySelector('[data-reglage="${cle}"]${valeur === undefined ? "" : `[value="${valeur}"]`}').click()`); await pause(300); };
const premiereFiche = async () => { await clic("nav-cameras"); await jusque(`document.querySelectorAll("#voisines button").length > 0`, "liste"); await js(`document.querySelector("#voisines button").click()`); await jusque(visible("vue-fiche"), "fiche"); };

const PARTIES = {
  telephone: () => principal(390, 844),
  ordinateur: () => principal(1440, 900),

  async pieges() {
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
  },

  async retard() {
  // Une réponse du GPS qui arrive trop tard ne prend pas la place de l'écran ouvert.
  await ouvrir(390, 844, GRENETTE);
  await js(`navigator.geolocation.watchPosition = (ok) => { window.repondre = () => ok({ coords: { longitude: ${GRENETTE[0]}, latitude: ${GRENETTE[1]}, accuracy: 8 } }); return 1; }`);
  await clic("mode-placer");
  await jusque(visible("vue-attente"), "écran d'attente");
  await photo("14-attente");
  await clic("nav-cameras");
  await js(`window.repondre()`);
  await pause(300);
  verifier(await js(visible("vue-cameras")), "réponse tardive du GPS : la liste reste ouverte");

  await ouvrir(390, 844, [5.7365, 45.2035]);
  await clic("mode-placer");
  await jusque(visible("vue-placer"), "placer hors contour");
  verifier(/en dehors/.test(await texte("placer-titre")), `147 m après la limite : ${await texte("placer-titre")}`);
  await photo("11-hors-contour");

  await ouvrir(390, 844, [2.3522, 48.8566]);
  await clic("ma-position");
  await jusque(`document.getElementById("temoin").dataset.etat === "dehors"`, "hors de la ville");
  await clic("nav-cameras");
  verifier(/dehors/.test(await texte("cameras-titre")) && !/aucune/i.test(await texte("vue-cameras")), `à Paris : ${await texte("temoin")} / ${await texte("cameras-sous")}`);
  },

  async petits() {
  for (const [l, h] of [[667, 375], [844, 390], [360, 640], [375, 553], [320, 568]]) {
    await ouvrir(l, h, GRENETTE);
    await clic("chercher");
    await taper("notre dame");
    await jusque(`document.querySelectorAll("#lieux button").length > 0`, "résultats");
    await photo("12-recherche");
    await js(`document.querySelector("#lieux button").click()`);
    await jusque(visible("trajet-resultat"), "trajet");
    await photo("13-itineraire");
    const caches = await js(`["chercher", "temoin", "aide-carte", "ma-position", "mode-itineraire", "mode-placer", "nav-carte", "nav-cameras", "compte"].filter((id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !e?.closest("#" + id);
    }).join(", ")`);
    verifier(!caches, `${taille()} boutons atteignables${caches ? `, sauf ${caches}` : ""}`);
  }
  },

  async refus() {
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
  },

  async neuf() {
    await ouvrir(390, 844, FILME);
    await jusque(`document.body.dataset.bandeau === "non"`, "bandeau parti");
    await pause(700);
    const part = await carteVisible();
    verifier(part >= 70, `au repos, on voit la carte sur ${part} % de l'écran`);
    await clic("temoin");
    await jusque(`document.getElementById("temoin").dataset.etat === "filme"`, "filmé");
    verifier(await js(`document.body.classList.contains("filme")`), `le témoin : ${await texte("temoin")}`);
    await photo("20-filme");

    await premiereFiche();
    verifier((await js(`document.body.dataset.bandeau`)) === "non", "sur une fiche, pas de bandeau");
    await jusque(visible("fiche-rues"), "rues nommées");
    verifier(/^Elle voit : /.test(await texte("fiche-rues")), await texte("fiche-rues"));
    await clic("fiche-isoler");
    await clic("nav-carte");
    verifier(await js(visible("isolee")), "une seule caméra : l'avertissement reste sur la carte");
    await clic("mode-placer");
    await jusque(visible("vue-placer"), "placer");
    verifier(!(await js(visible("isolee"))), "« Hors champ » remontre toutes les caméras");
    await clic("nav-carte");

    await premiereFiche();
    await pause(900);
    let [x, y] = await milieu("poignee");
    await glisser(x, y, y + 90);
    verifier((await js(`document.getElementById("feuille").dataset.taille`)) === "reduite", "tirer vers le bas baisse le panneau");
    [x, y] = await milieu("poignee");
    await glisser(x, y, y - 80);
    verifier((await js(`document.getElementById("feuille").dataset.taille`)) === "normale", "tirer vers le haut le remonte");
    [x, y] = await milieu("poignee");
    await glisser(x, y, y + 260);
    verifier(!(await js(visible("feuille"))), "tirer loin l'enlève");

    let trouve = false;
    for (let k = 0; k < 60 && !trouve; k++) {
      await toucher(50 + (k % 10) * 32, 180 + Math.floor(k / 10) * 60);
      await pause(120);
      trouve = await js(visible("vue-repere"));
      if (!trouve) await clic("nav-carte");
    }
    verifier(trouve, `toucher un lieu : ${trouve ? await texte("vue-repere") : "rien trouvé"}`);
    await photo("21-lieu");

    await clic("compte");
    await clic("vers-reglages");
    await regler("theme", "clair");
    const avant = await js(`getComputedStyle(document.body).backgroundColor`);
    // Plusieurs changements d'affilée, sans attendre que la carte suive.
    await js(`for (const v of ["sombre", "clair", "sombre"]) document.querySelector('[data-reglage="theme"][value="' + v + '"]').click()`);
    await regler("palette", "plan");
    await regler("rayon", "200");
    await pause(1200);
    verifier((await js(`getComputedStyle(document.body).backgroundColor`)) !== avant, "thème sombre sans recharger");
    await clic("nav-carte");
    await photo("22-plan-nuit");
    await ouvrir(390, 844, FILME);
    await clic("compte");
    await clic("vers-reglages");
    const gardes = await js(`["theme", "palette", "rayon"].map((c) => document.querySelector('[data-reglage="' + c + '"]:checked').value).join() + document.querySelector('[data-reglage="prudentes"]').checked`);
    verifier(gardes === "sombre,plan,200true", `réglages gardés : ${gardes}`);
    await clic("reglages-origine");
    await pause(500);
    verifier((await js(`document.querySelector('[data-reglage="palette"]:checked').value`)) === "riso", "réglages d'origine remis");
  },

  async filtres() {
    await ouvrir(390, 844, FILME);
    await jusque(`document.body.dataset.bandeau === "non"`, "bandeau parti");
    await clic("ma-position");
    await jusque(`document.getElementById("temoin").dataset.etat === "filme"`, "filmé");
    await clic("filtres");
    await pause(700);
    verifier((await carteVisible()) >= 25, "la carte reste visible derrière les filtres");
    await photo("30-filtres");
    await regler("prudentes");
    verifier(await js(visible("isolee")), `rappel : ${await texte("isolee")}`);
    verifier((await js(`document.getElementById("temoin").dataset.etat`)) === "filme", "masquer ne change pas le témoin");
    for (const cle of ["transports", "commerces", "restos", "services", "culture", "noms", "points", "champs"]) await regler(cle);
    await clic("nav-carte");
    await photo("31-tout-masque");
    verifier(/9 en cours/.test(await js(`document.getElementById("filtres").getAttribute("aria-label")`)), "le bouton dit combien de filtres sont en cours");
    await toucher(195, 420);
    await pause(300);
    verifier(!(await js(visible("vue-fiche"))) && !(await js(visible("vue-repere"))), "ce qui est masqué ne se touche plus");
    await ouvrir(390, 844, FILME);
    verifier(await js(visible("isolee")), "filtres gardés au lancement suivant, rappel compris");
    await jusque(`document.body.dataset.bandeau === "non"`, "bandeau parti");
    await premiereFiche();
    await clic("fiche-isoler");
    await pause(500);
    await clic("nav-carte");
    await photo("32-isolee-malgre-filtres");
    await clic("isolee-tout");
    verifier(await js(visible("isolee")), "après l'isolement, le rappel des filtres revient");
    await clic("isolee-tout");
    verifier(!(await js(visible("isolee"))), "« Tout afficher » remet les caméras");
    await clic("filtres");
    await clic("filtres-tout");
    await pause(400);
    verifier((await js(`[...document.querySelectorAll("#vue-filtres [role=switch]")].every((c) => c.checked)`)) && (await js(`document.getElementById("filtres").getAttribute("aria-label")`)) === "Filtres de la carte", "tout est remis");
    await js(`document.querySelector('[name="r-zones"][value="contours"]').click()`);
    verifier(!(await js(visible("isolee"))), "« Contour » allège les zones sans rien masquer");
    await photo("33-contour");
    await ouvrir(320, 568, FILME);
    await clic("filtres");
    await jusque(visible("vue-filtres"), "filtres sur petit écran");
    verifier(await js(`document.querySelector('[name="r-zones"][value="contours"]').checked`), "« Contour » est gardé au lancement suivant");
    await js(`document.querySelector('[data-choix="zones"]').scrollIntoView({ block: "center" })`);
    verifier(await js(`[...document.querySelectorAll('[data-choix="zones"] .segments span')].every((e) => { const [a, b] = [e, e.parentElement].map((x) => x.getBoundingClientRect()); return a.width <= b.width - 4 && a.height < 30; })`), "les quatre dessins de zone tiennent sur un petit écran");
    verifier((await texte("mode-placer")) === "Hors champ", "l'onglet s'appelle « Hors champ »");
    await photo("34-contour-petit");
    // La gare : vingt et une caméras voient le même quai.
    await js(`document.querySelector('[name="r-zones"][value="normales"]').click()`);
    await ouvrir(390, 844, [5.71455, 45.19041]);
    await clic("ma-position");
    await jusque(`/filmé/i.test(document.getElementById("temoin").innerText)`, "témoin à la gare");
    await pause(1500);
    const fondu = await roseVif();
    await photo("36-gare-fondue");
    await js(`document.querySelector('[data-reglage="fondues"]').click()`);
    const empile = await roseVif();
    await photo("37-gare-empilee");
    verifier(fondu < 12 && empile > 3 * fondu, `fondues, les zones laissent voir la rue : ${fondu} % de rose vif, contre ${empile} % empilées`);
    await js(`document.querySelector('[data-reglage="fondues"]').click()`);
    verifier(Math.abs((await roseVif()) - fondu) <= 2, "le réglage se remet sans recharger");
    verifier(/^\d+ caméras te voient$/m.test(await js(`document.getElementById("temoin").innerText`)), `le nombre de caméras reste annoncé : ${await texte("temoin")}`);
    const coupes = () => js(`[...document.querySelectorAll(".menu span")].filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent).join(", ")`);
    for (const [l, h] of [[320, 568], [360, 740], [375, 667], [390, 844], [667, 375], [1280, 800]]) {
      await ouvrir(l, h, FILME);
      const repos = await coupes();
      await clic("mode-placer");
      await jusque(visible("vue-placer"), "hors champ");
      await pause(500);
      const ouvert = await coupes();
      verifier(!repos && !ouvert, `${taille()} noms du menu entiers${repos || ouvert ? `, sauf ${repos} ${ouvert}` : ""}`);
      if (l === 320) await photo("35-menu");
    }
  },

  /** Trois villes servies : la première ouvre la carte, les autres la rejoignent, les filtres en masquent. */
  async villes() {
    const nombre = (id) => js(`Number(document.getElementById("${id}").textContent.replace(/\\D/g, ""))`);
    const reunies = (n, quoi) => jusque(`[...document.querySelectorAll("[id^=etat-]")].filter((e) => /caméras/.test(e.textContent)).length === ${n}`, quoi);
    await ouvrir(390, 844, FILME);
    await reunies(3, "trois villes réunies");
    const total = await nombre("total");
    const etats = await Promise.all(["etat-grenoble", "etat-lyon", "etat-montelimar"].map(nombre));
    verifier(etats.every((n) => n > 0) && etats.reduce((a, b) => a + b) === total, `total ${total} = ${etats.join(" + ")}`);
    await clic("filtres");
    await pause(500);
    await photo("40-villes");
    await clic("aller-montelimar");
    await pause(500);
    await clic("nav-cameras");
    verifier(await js(`document.querySelectorAll("#voisines button").length > 0`), "à Montélimar, la liste montre ses caméras");
    await clic("nav-carte");
    await photo("41-montelimar");
    await clic("chercher");
    await taper("victor hugo");
    await jusque(`document.querySelectorAll("#lieux button").length > 0`, "résultats");
    verifier(/Montélimar$/.test(await js(`document.querySelector("#lieux button").textContent`)), `la ville regardée d'abord : ${await texte("lieux")}`);
    await photo("42-recherche");
    await clic("nav-carte");
    await regler("lyon");
    await reunies(2, "Lyon masquée");
    verifier((await nombre("total")) === etats[0] + etats[2], `sans Lyon : ${await nombre("total")}`);
    await regler("grenoble");
    await reunies(1, "Montélimar seule");
    await regler("montelimar");
    verifier((await js(`document.querySelector('[data-reglage="montelimar"]').checked`)) && /au moins une/.test(await texte("avis")), "la dernière ville ne se masque pas");
    await ouvrir(390, 844, FILME);
    await pause(1500);
    verifier((await nombre("total")) === etats[2] && (await texte("compteur-ville")) === "Montélimar", "choix gardé au lancement suivant");
    await clic("aller-lyon");
    await reunies(2, "Lyon remise par « Y aller »");
    await pause(500);
    await clic("nav-cameras");
    verifier(await js(`document.querySelectorAll("#voisines button").length > 0`), "« Y aller » remet une ville masquée");
    await clic("nav-carte");
    await photo("43-lyon");
    await clic("filtres-tout");
    await reunies(3, "tout afficher");
    await ouvrir(320, 568, FILME);
    await clic("filtres");
    await reunies(3, "petit écran");
    await photo("44-villes-petit");
  },

  async acces() {
    for (const theme of ["light", "dark"]) {
      await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
      await ouvrir(390, 844, FILME);
      await jusque(`document.body.dataset.bandeau === "non"`, "bandeau parti");
      const noter = async (nom) => { await pause(650); const d = await defauts(); verifier(!d.petites.length && !d.pales.length, `${theme} ${nom} ${d.petites.length ? `trop petits : ${d.petites.join(", ")}` : ""} ${d.pales.length ? `trop pâles : ${d.pales.join(", ")}` : ""}`); };
      await noter("carte");
      await clic("ma-position"); await jusque(`document.getElementById("temoin").dataset.etat !== "inconnu"`, "position"); await noter("position");
      await premiereFiche(); await clic("calcul"); await noter("fiche");
      await clic("nav-cameras"); await noter("caméras");
      await clic("compte"); await noter("moi"); await clic("vers-reglages"); await noter("réglages"); await fermer("reglages"); await clic("nav-carte"); await clic("filtres"); await noter("filtres"); await clic("compte"); await clic("vers-legende"); await noter("explication");
      await clic("mode-itineraire"); await noter("recherche"); await taper("notre dame"); await pause(300); await js(`document.querySelector("#lieux button").click()`); await jusque(visible("trajet-resultat"), "trajet"); await noter("trajet");
      await clic("mode-placer"); await jusque(visible("vue-placer"), "placer"); await noter("hors champ");
    }
    // Au clavier seul : ouvrir une caméra depuis la liste, puis revenir.
    await clic("nav-cameras");
    await js(`document.querySelector("#voisines button").focus()`);
    for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await jusque(visible("vue-fiche"), "fiche au clavier");
    const echap = async () => { for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await pause(200); };
    await echap();
    verifier(await js(visible("vue-cameras")), "Échap ramène à la liste");
    await echap();
    verifier(!(await js(visible("feuille"))), "puis à la carte");
    await ouvrir(195, 422, FILME);
    await pause(3200);
    const part = await carteVisible();
    verifier(part >= 25, `texte agrandi à 200 % : carte visible à ${part} %`);
    await photo("23-zoom");
  },

  /** Avec outils/faux-serveur.mjs : les écrans des membres, dans les deux thèmes. */
  async membres() {
    for (const theme of ["light", "dark"]) {
      await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
      await ouvrir(390, 844, [5.7281, 45.1909]);
      const noter = async (nom) => { await pause(700); const d = await defauts(); verifier(!d.petites.length && !d.pales.length, `${theme} ${nom} ${d.petites.length ? `trop petits : ${d.petites.join(", ")}` : ""} ${d.pales.length ? `trop pâles : ${d.pales.join(", ")}` : ""}`); await photo(`m-${theme}-${nom}`); };
      await clic("compte");
      if (theme === "light") {
        await js(`document.getElementById("compte-pseudo").value = "Lea"; document.getElementById("compte-passe").value = "mot de passe"`);
        await clic("compte-entrer");
      }
      await jusque(visible("compte-connecte"), "connexion");
      verifier((await texte("compte-titre")) === "Salut Lea" && !(await js(visible("membre-sous"))), `${theme} ${await texte("compte-sous")}`);
      await noter("compte");
      await clic("compte-moderation"); await jusque(visible("vue-moderation"), "modération"); await noter("moderation");
      await fermer("moderation"); await jusque(visible("vue-compte"), "retour au compte");
      await clic("nav-carte"); await clic("ma-position"); await pause(1200);
      await premiereFiche(); await jusque(visible("fiche-membres"), "partie membres"); await js(`document.getElementById("fiche-membres").scrollIntoView()`); await noter("fiche");
      await clic("nav-carte"); await clic("ajouter"); await jusque(visible("vue-ajout"), "ajout"); await noter("ajout");
    }
  },

  async panne() {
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
  },
};

try {
  const partie = process.argv[4];
  await PARTIES[partie]();
  if (partie !== "panne") verifier(erreurs.length === 0, `${partie} : ${erreurs.join(" | ") || "aucune erreur"}`);
  const attendus = new Set([new URL(url).host, "tiles.openfreemap.org", ...(partie === "membres" ? ["127.0.0.1:5530"] : [])]);
  verifier([...hotes].every((h) => attendus.has(h)), `${partie} : hôtes contactés ${[...hotes].join(", ")}`);
} catch (e) {
  verifier(false, `${process.argv[4]} : ${e.message}`);
  await photo(`echec-${process.argv[4]}`);
} finally {
  fermerChrome();
}
