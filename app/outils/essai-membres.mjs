// Trois membres se servent de l'app avec un serveur local, base vidée.
// node outils/essai-membres.mjs <adresse de l'app> <dossier des captures>
import { execFileSync } from "node:child_process";
import { cdp, clic, erreurs, etre, fermerChrome, hotes, js, jusque, ouvrir, photo, texte, toucher, verifier, visible } from "./chrome.mjs";

const sql = (r) => execFileSync("docker", ["exec", "-i", "supabase_db_angle-mort", "psql", "-U", "postgres", "-tA", "-v", "ON_ERROR_STOP=1"], { input: r, encoding: "utf8" }).trim();
const remplir = (id, v) => js(`{ const c = document.getElementById("${id}"); c.value = ${JSON.stringify(v)}; c.dispatchEvent(new Event("input")); c.dispatchEvent(new Event("change")); }`);
const avis = async (motif) => { await jusque(`${visible("avis")} && ${motif}.test(document.getElementById("avis").textContent)`, `avis ${motif}`); return texte("avis"); };
const fermer = (vue) => js(`document.querySelector("#vue-${vue} [data-fermer]").click()`);
const entrer = async (pseudo, code) => {
  await clic("compte");
  if (code && !(await js(visible("compte-code")))) await clic("compte-autre");
  if (code) await remplir("compte-code", code);
  await remplir("compte-pseudo", pseudo);
  await remplir("compte-passe", "mot de passe long");
  await clic("compte-entrer");
};
const sortir = async () => { await clic("compte"); await clic("compte-sortir"); await jusque(visible("compte-formulaire"), "déconnexion"); };
const total = () => js(`Number(document.getElementById("total").textContent.replace(/\\D/g, ""))`);

const rpcDirect = async (statut) => sql(`insert into prive.etats (camera, statut, par_moderateur) select id, '${statut}', true from prive.cameras on conflict (camera) do update set statut = excluded.statut, par_moderateur = true`);
const LIEU = [5.7300, 45.1868];
sql(`delete from auth.users; truncate prive.invitations, prive.cameras, prive.etats, prive.votes, prive.propositions, prive.confirmations, prive.aimes, prive.commentaires, prive.signalements, prive.photos, prive.journal cascade;
  insert into prive.invitations (code, role, restantes) values ('code-ana', 'utilisateur', 1), ('code-bob', 'utilisateur', 1), ('code-chef', 'admin', 1);
  select prive.importer_osm();`);

try {
  await ouvrir(390, 844, LIEU);
  verifier([...hotes].every((h) => !h.includes("54321")), "sans compte, le serveur n'est jamais contacté");
  const avant = await total();

  await entrer("Ana", "mauvais-code");
  verifier(/faux/.test(await avis("/code/")), "mauvais code refusé");
  await photo("m1-inscription");
  await entrer("Ana", "code-ana");
  await jusque(visible("compte-connecte"), "compte créé");
  verifier(/Salut Ana/.test(await texte("compte-titre")) && !(await js(visible("compte-moderation"))), `compte : ${await texte("compte-sous")}`);
  await clic("nav-carte");

  await clic("ma-position");
  await jusque(`document.getElementById("temoin").dataset.etat !== "inconnu"`, "position");
  await clic("ajouter");
  await jusque(visible("vue-ajout"), "écran d'ajout");
  await remplir("ajout-direction", "90");
  await remplir("ajout-support", "mur");
  await photo("m2-ajout");
  await clic("ajout-envoyer");
  await avis("/ajoutée/");
  await jusque(visible("vue-fiche"), "fiche de la caméra ajoutée");
  verifier((await total()) === avant + 1, `ajoutée, ${avant} puis ${await total()} : ${await texte("fiche-sous")}`);
  await jusque(visible("fiche-membres"), "partie membres");
  verifier(!(await js(visible("vote-boutons"))), "on ne vote pas pour soi");
  await photo("m3-fiche-ana");
  const [lon, lat] = sql("select lon || ' ' || lat from prive.cameras").split(" ").map(Number);
  verifier(Math.hypot((lon - LIEU[0]) * 78500, (lat - LIEU[1]) * 111132) < 60, "posée près de l'endroit visé");

  await sortir();
  verifier((await total()) === avant, "déconnectée, les ajouts ne se voient plus");

  await entrer("Bob", "code-bob");
  await jusque(visible("compte-connecte"), "bob");
  await clic("nav-carte");
  await etre(lon, lat, 8);
  await clic("ma-position");
  const ouvrirCamera = async () => {
    // Zoomé sur la caméra par « Ma position », elle est au centre de la carte visible.
    await jusque(`document.getElementById("temoin").dataset.etat !== "inconnu"`, "position");
    await new Promise((r) => setTimeout(r, 1000));
    await clic("ma-position"); // la feuille a pris sa taille : le recentrage tombe juste
    await new Promise((r) => setTimeout(r, 2000));
    const [x, y] = await js(`(() => { const h = document.getElementById("haut").getBoundingClientRect().bottom + 20, f = document.getElementById("feuille").getBoundingClientRect().top - 30; return [innerWidth / 2, (h + f) / 2]; })()`);
    await toucher(x, y);
    await jusque(visible("fiche-membres"), "fiche");
  };
  await ouvrirCamera();
  verifier(/utilisateur/.test(await texte("fiche-sous")), `bob ouvre la caméra d'Ana : ${await texte("fiche-sous")}`);
  await etre(lon + 0.003, lat, 8);
  await new Promise((r) => setTimeout(r, 1500));
  await clic("vote-oui");
  verifier(true, `de loin : ${await avis("/Rapproche/")}`);
  await etre(lon, lat, 8);
  await new Promise((r) => setTimeout(r, 1500));
  await clic("vote-oui");
  await avis("/compté/");
  await jusque(`/1 oui/.test(document.getElementById("vote-compte").textContent)`, "vote affiché");
  await remplir("commentaire", "<img src=x onerror=alert(1)> Toujours là.");
  await clic("commenter-envoyer");
  await jusque(`document.querySelectorAll("#commentaires .commentaire").length === 1`, "commentaire");
  verifier(await js(`document.querySelectorAll("#commentaires img").length === 0`), `commentaire hostile affiché en texte : ${(await texte("commentaires")).slice(0, 80)}`);
  await clic("aimer");
  await jusque(`document.getElementById("aimes").textContent === "1"`, "j'aime");
  await photo("m4-fiche-bob");

  // Une photo passe par le même chemin qu'avec l'appareil du téléphone.
  await js(`(async () => { const c = document.createElement("canvas"); c.width = 3000; c.height = 2000; c.getContext("2d").fillRect(0, 0, 900, 900);
    const b = await new Promise((r) => c.toBlob(r, "image/png")); const d = new DataTransfer(); d.items.add(new File([b], "p.png", { type: "image/png" }));
    const i = document.getElementById("fiche-photo"); i.files = d.files; i.dispatchEvent(new Event("change")); })()`);
  verifier(true, `photo : ${await avis("/validation/")}`);

  await clic("corriger");
  await jusque(visible("vue-ajout"), "correction");
  await new Promise((r) => setTimeout(r, 1500));
  verifier((await texte("ajout-degres")) === "90°", "la correction part de l'état actuel");
  // La feuille change de taille, on attend, on ne touche pas la carte : la caméra ne doit pas bouger.
  await js(`document.querySelector("#ajout-types [data-type=dome]").click()`);
  await new Promise((r) => setTimeout(r, 1000));
  await js(`document.querySelector("#ajout-types [data-type=fixe]").click()`);
  await new Promise((r) => setTimeout(r, 1000));
  await clic("ajout-envoyer");
  verifier(true, `rien de changé : ${await avis("/Rien n'a changé/")}`);
  await js(`document.getElementById("ajout-ignoree").click()`);
  await clic("ajout-envoyer");
  await avis("/proposée/");
  verifier(sql("select coalesce(direction::text, '-') || direction_inconnue || coalesce(lon::text, ' sur place') from prive.propositions") === "-true sur place", "« Je ne sais pas » part bien au serveur");
  sql("delete from prive.propositions");
  await jusque(visible("fiche-membres"), "retour fiche");
  await remplir("commentaire", "brouillon");
  await clic("corriger");
  await jusque(visible("vue-ajout"), "correction");
  verifier((await js(`document.getElementById("commentaire").value`)) === "", "un brouillon ne suit pas sur une autre caméra");
  await new Promise((r) => setTimeout(r, 1000));
  await remplir("ajout-direction", "180");
  await clic("ajout-envoyer");
  await avis("/proposée/");
  verifier(sql("select direction || '/' || coalesce(lon::text, 'sur place') from prive.propositions") === "180/sur place", "seule la direction part au serveur");

  await sortir();
  await entrer("Chef", "code-chef");
  await jusque(visible("compte-moderation"), "modérateur");
  await photo("m5-compte-admin");
  await clic("compte-moderation");
  await jusque(visible("vue-moderation"), "modération");
  verifier(/^3 en attente/.test(await texte("moderation-sous")), `file : ${await texte("attentes")}`);
  await photo("m6-moderation");
  for (let n = 3; n > 0; n--) {
    await js(`document.querySelector("#attentes .bouton.bleu").click()`);
    await jusque(n > 1 ? `/^${n - 1} /.test(document.getElementById("moderation-sous").textContent)` : `/Rien/.test(document.getElementById("moderation-sous").textContent)`, "décision");
  }
  verifier(sql("select string_agg(objet || ':' || decision, ' ' order by id) from prive.journal") === "photo:valider camera:verifiee proposition:accepter", "décisions enregistrées");
  await clic("compte");
  await clic("compte-inviter");
  await jusque(visible("invitation-bloc"), "invitation");
  verifier(/^\S{4}-\S{4}-\S{4}$/.test(await texte("invitation")), `invitation : ${(await texte("invitation")).replace(/[a-z0-9]/g, "x")}`);
  await clic("nav-carte");
  await clic("ma-position");
  await ouvrirCamera();
  await jusque(`document.querySelectorAll("#photos img").length === 1 && document.querySelector("#photos img").naturalWidth > 0`, "photo validée");
  verifier((await js(`document.querySelector("#photos img").naturalWidth`)) === 1280, "photo réduite et affichée");
  verifier(/180°/.test(await texte("fiche-origine")), `correction appliquée : ${await texte("fiche-origine")}`);
  await photo("m7-fiche-moderateur");
  await clic("fiche-retirer");
  await clic("fiche-retirer");
  await avis("/retirée/");
  await jusque(`Number(document.getElementById("total").textContent.replace(/\\D/g, "")) === ${avant}`, "caméra retirée");
  verifier(true, "le modérateur retire la caméra en deux appuis");
  await clic("compte");
  await clic("compte-moderation");
  await jusque(`/Retirée/.test(document.getElementById("attentes").innerText)`, "caméra retirée listée");
  await photo("m8-revenir");
  await js(`[...document.querySelectorAll("#attentes article")].find((a) => /Retirée/.test(a.innerText)).querySelector(".bleu").click()`);
  await jusque(`Number(document.getElementById("total").textContent.replace(/\\D/g, "")) === ${avant + 1}`, "caméra rétablie");
  verifier(true, "et la rétablit");
  await rpcDirect("retiree");

  // Session gardée au redémarrage, puis serveur coupé.
  await ouvrir(390, 844, LIEU);
  await clic("compte");
  await jusque(visible("compte-connecte"), "session gardée");
  verifier(true, "la session survit au redémarrage de l'app");
  verifier(erreurs.length === 0, `erreurs : ${erreurs.join(" | ") || "aucune"}`);
  execFileSync("docker", ["pause", "supabase_kong_angle-mort"]);
  try {
    await ouvrir(390, 844, LIEU);
    verifier((await total()) === avant, "serveur coupé : la carte publique reste là");
    verifier(await js(visible("membres-absents")), `et l'app le dit tout de suite : ${await texte("membres-absents")}`);
    await photo("m9-absents");
  } finally {
    execFileSync("docker", ["unpause", "supabase_kong_angle-mort"]);
  }
  await jusque(`!document.getElementById("membres-absents").textContent.includes("Chargement")`, "abandon");
  await clic("membres-absents");
  await jusque(`document.getElementById("membres-absents").hidden`, "nouvel essai");
  verifier(true, "serveur revenu : un appui suffit, sans recharger");

  // Jeton périmé et renouvellement impossible : la session ne doit pas être effacée.
  await js(`{ const s = JSON.parse(localStorage.getItem("angle-mort-session")); s.expires_at = 1; localStorage.setItem("angle-mort-session", JSON.stringify(s)); }`);
  await cdp("Network.setBlockedURLs", { urls: ["*/auth/v1/token*"] });
  await ouvrir(390, 844, LIEU);
  await jusque(`/Réessayer/.test(document.getElementById("membres-absents").textContent)`, "échec du renouvellement");
  verifier(await js(`localStorage.getItem("angle-mort-session") !== null`), "renouvellement impossible : la session est gardée");
  await cdp("Network.setBlockedURLs", { urls: [] });
  await clic("membres-absents");
  await jusque(`document.getElementById("membres-absents").hidden`, "session reprise");

  // Se déconnecter pendant un téléchargement : les données des membres ne reviennent pas.
  sql("delete from prive.etats");
  await js(`{ const vrai = window.fetch; window.fetch = async (u, o) => { if (String(u).includes("rpc/contributions")) await new Promise((r) => setTimeout(r, 2500)); return vrai(u, o); }; }`);
  await js(`Object.defineProperty(document, "visibilityState", { get: () => "visible" }); Date.now = () => new Date().getTime() + 3600e3 * 0.4; document.dispatchEvent(new Event("visibilitychange"))`);
  await new Promise((r) => setTimeout(r, 600));
  await clic("compte");
  await clic("compte-sortir");
  await new Promise((r) => setTimeout(r, 4000));
  verifier((await total()) === avant && (await js(visible("compte-formulaire"))), "déconnecté pendant un chargement : rien ne revient");
  await entrer("Chef");
  await jusque(visible("compte-connecte"), "retour");
  await clic("compte-supprimer");
  await clic("compte-supprimer");
  await jusque(visible("compte-formulaire"), "compte supprimé");
  verifier(sql("select count(*) from prive.profils where pseudo = 'Chef'") === "0", "compte supprimé pour de bon");
} catch (e) {
  verifier(false, `${e.message} | avis : ${await texte("avis").catch(() => "")} | erreurs : ${erreurs.join(" ")}`);
  await photo("m-echec");
} finally {
  fermerChrome();
}
