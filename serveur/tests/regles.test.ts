import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { client, inscrire, membre, rpc, sql, vider } from "./outils";

const ICI = { p_lon: 5.7275, p_lat: 45.1905, p_precision: 10 };
const LOIN = { p_lon: 5.7300, p_lat: 45.1905, p_precision: 10 };
const voter = (c: SupabaseClient, camera: string, existe: boolean, lieu: object = ICI) =>
  rpc<string>(c, "voter", { p_camera: camera, p_existe: existe, ...lieu });
const ajouter = (c: SupabaseClient, champs: object = {}) =>
  rpc<{ resultat: string; id: string }>(c, "ajouter_camera", { p_lon: 5.7280, p_lat: 45.1905, p_type: "fixe", p_direction: 90, p_support: "mur", ...champs });
type Contributions = {
  ajouts: { id: string; statut: string; type: string }[];
  statuts: Record<string, string>;
  corrections: { camera: string; direction: number | null; lon: number | null }[];
};
const contributions = (c: SupabaseClient) => rpc<Contributions>(c, "contributions");
const fiche = (c: SupabaseClient, camera: string) => rpc<any>(c, "fiche", { p_camera: camera });
const vieillir = (jours: number) => sql(`update prive.votes set cree_le = cree_le - interval '${jours} days'`);

let ana: SupabaseClient, bob: SupabaseClient, cleo: SupabaseClient, modo: SupabaseClient, admin: SupabaseClient;
beforeAll(async () => {
  vider();
  [ana, bob, cleo] = [await membre("Ana"), await membre("Bob"), await membre("Cleo")];
  modo = await membre("Modo", "moderateur");
  admin = await membre("Admin", "admin");
});
beforeEach(() => {
  sql(`truncate prive.cameras, prive.etats, prive.votes, prive.propositions, prive.confirmations, prive.aimes, prive.commentaires, prive.signalements, prive.photos, prive.journal cascade;
    update prive.profils set suspendu = false;`);
});

describe("compte", () => {
  test("sans bonne invitation, pas de compte", async () => {
    expect((await inscrire(client(), "Zed", "faux")).error).not.toBeNull();
    expect(await rpc(client(), "verifier_invitation", { p_code: "faux", p_pseudo: "Zed" })).toBe("code");
    expect(sql("select count(*) from auth.users where email like 'zed%'")).toBe("0");
  });

  test("une invitation s'épuise, et expire", async () => {
    sql("insert into prive.invitations (code, restantes) values ('une-fois', 1)");
    expect(await rpc(client(), "verifier_invitation", { p_code: "une-fois", p_pseudo: "Yan" })).toBe("ok");
    expect((await inscrire(client(), "Yan", "une-fois")).error).toBeNull();
    expect((await inscrire(client(), "Yin", "une-fois")).error).not.toBeNull();
    sql("insert into prive.invitations (code, restantes, expire_le) values ('vieille', 5, now() - interval '1 minute')");
    expect((await inscrire(client(), "Yin", "vieille")).error).not.toBeNull();
  });

  test("pseudo pris ou malformé refusé, et l'adresse doit correspondre au pseudo", async () => {
    sql("insert into prive.invitations (code, restantes) values ('dix', 10)");
    const verifier = (p_pseudo: string) => rpc(client(), "verifier_invitation", { p_code: "dix", p_pseudo });
    expect(await verifier("ANA")).toBe("pris");
    for (const p of ["a", "<b>x</b>", "un deux", "x".repeat(21)]) expect(await verifier(p)).toBe("pseudo");
    const { error } = await client().auth.signUp({ email: "autre@exemple.fr", password: "mot de passe long", options: { data: { pseudo: "Xena", code: "dix" } } });
    expect(error).not.toBeNull();
  });

  test("on ne choisit pas son rôle", async () => {
    sql("insert into prive.invitations (code, restantes) values ('role', 1)");
    const c = client();
    await c.auth.signUp({ email: "malin@angle-mort.invalid", password: "mot de passe long", options: { data: { pseudo: "Malin", code: "role", role: "admin" } } });
    expect(await rpc(c, "mon_profil")).toMatchObject({ pseudo: "Malin", role: "utilisateur" });
    await c.auth.updateUser({ data: { role: "admin" } });
    expect(await rpc(c, "mon_profil")).toMatchObject({ role: "utilisateur" });
  });

  test("supprimer son compte efface ses votes et commentaires, garde ses caméras sans nom", async () => {
    const dan = await membre("Dan");
    const { id } = await ajouter(dan);
    await voter(dan, "osm-node-1", true);
    await rpc(dan, "commenter", { p_camera: "osm-node-1", p_texte: "vu" });
    expect(await rpc(dan, "supprimer_mon_compte")).toBe("ok");
    expect(sql("select count(*) from auth.users where email like 'dan@%'")).toBe("0");
    expect(sql("select (select count(*) from prive.votes) + (select count(*) from prive.commentaires)")).toBe("0");
    expect((await contributions(ana)).ajouts.map((a) => a.id)).toEqual([id]);
  });
});

describe("accès", () => {
  const LECTURES: [string, object][] = [["contributions", {}], ["fiche", { p_camera: "osm-node-1" }], ["file_moderation", {}]];
  const ACTIONS: [string, object][] = [
    ["voter", { p_camera: "osm-node-1", p_existe: true, ...ICI }],
    ["ajouter_camera", { p_lon: 5.728, p_lat: 45.19, p_type: "dome", p_direction: null, p_support: null }],
    ["proposer_correction", { p_camera: "osm-node-1", p_type: "dome", p_direction: null, p_lon: null, p_lat: null, p_support: null }],
    ["commenter", { p_camera: "osm-node-1", p_texte: "x" }],
    ["aimer", { p_camera: "osm-node-1", p_oui: true }],
    ["creer_invitation", { p_usages: 1, p_jours: 7 }],
    ["moderer", { p_objet: "camera", p_cible: "osm-node-1", p_decision: "retiree" }],
    ["supprimer_mon_compte", {}],
  ];

  test("un inconnu avec la clé publique n'a accès à rien", async () => {
    for (const [nom, args] of [...LECTURES, ...ACTIONS]) {
      expect((await client().rpc(nom, args)).error, nom).not.toBeNull();
    }
  });

  test("un membre suspendu ne lit et n'écrit plus rien, même déjà connecté", async () => {
    sql("update prive.profils set suspendu = true where pseudo = 'Bob'");
    for (const [nom, args] of [...LECTURES, ...ACTIONS]) {
      expect((await bob.rpc(nom, args)).error, nom).not.toBeNull();
    }
    expect((await bob.storage.from("photos").upload(`${(await bob.auth.getUser()).data.user!.id}/s.jpg`, new Blob(["x"], { type: "image/jpeg" }))).error).not.toBeNull();
  });

  test("les tables et fonctions internes ne sont pas joignables", async () => {
    for (const table of ["profils", "votes", "invitations", "cameras"]) {
      expect((await ana.from(table).select()).error).not.toBeNull();
      expect((await ana.schema("prive").from(table).select()).error).not.toBeNull();
    }
    expect((await ana.schema("prive").rpc("importer_osm")).error).not.toBeNull();
  });

  test("chaque fonction exposée est connue de ces essais", () => {
    const exposees = sql(`select string_agg(proname, ',' order by proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')`).split(",");
    expect(exposees).toEqual(["aimer", "ajouter_camera", "ajouter_photo", "commenter", "confirmer_correction", "contributions", "creer_invitation", "fiche",
      "file_moderation", "moderer", "mon_profil", "proposer_correction", "signaler", "supprimer_mon_compte", "verifier_invitation", "voter"]);
    expect(sql(`select string_agg(proname, ',') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`)).toBe("verifier_invitation");
  });

  test("un simple membre ne modère pas et n'invite pas", async () => {
    expect((await ana.rpc("file_moderation")).error).not.toBeNull();
    expect((await ana.rpc("creer_invitation", { p_usages: 1, p_jours: 7 })).error).not.toBeNull();
    expect((await ana.rpc("moderer", { p_objet: "camera", p_cible: "osm-node-1", p_decision: "retiree" })).error).not.toBeNull();
  });
});

describe("vote sur place", () => {
  test("il faut être à moins de 20 m, avec une position précise", async () => {
    expect(await voter(ana, "osm-node-1", true, LOIN)).toBe("loin");
    expect(await voter(ana, "osm-node-1", true, { ...ICI, p_precision: 80 })).toBe("imprecis");
    expect(await voter(ana, "osm-node-1", true, { ...ICI, p_precision: null })).toBe("imprecis");
    expect(await voter(ana, "osm-node-1", true, { ...ICI, p_precision: -5 })).toBe("imprecis");
    expect(await voter(ana, "osm-node-1", true, { p_lon: null, p_lat: null, p_precision: 5 })).toBe("imprecis");
    expect(await voter(ana, "inventee", true)).toBe("inconnue");
    expect(sql("select count(*) from prive.votes")).toBe("0");
    expect(await voter(ana, "osm-node-1", true)).toBe("ok");
  });

  test("la position n'est gardée nulle part", () => {
    const colonnes = sql("select string_agg(column_name, ',') from information_schema.columns where table_schema = 'prive' and table_name = 'votes'");
    expect(colonnes).not.toMatch(/lon|lat|precision|position/);
  });

  test("un seul vote par caméra tous les 30 jours", async () => {
    await voter(ana, "osm-node-1", true);
    expect(await voter(ana, "osm-node-1", false)).toBe("deja");
    expect(await voter(bob, "osm-node-1", true)).toBe("ok");
    vieillir(31);
    expect(await voter(ana, "osm-node-1", false)).toBe("ok");
    expect((await fiche(cleo, "osm-node-1")).oui).toBe(1);
    expect((await fiche(cleo, "osm-node-1")).non).toBe(1);
  });

  test("deux votes simultanés du même compte ne comptent qu'une fois", async () => {
    const r = await Promise.all([1, 2, 3, 4].map(() => voter(ana, "osm-node-1", true)));
    expect(r.filter((x) => x === "ok")).toHaveLength(1);
  });

  test("2 OUI vérifient, 2 NON masquent, et un partage ne tranche pas", async () => {
    await voter(ana, "osm-node-1", true);
    expect((await contributions(ana)).statuts).toEqual({});
    await voter(bob, "osm-node-1", true);
    expect((await contributions(ana)).statuts).toEqual({ "osm-node-1": "verifiee" });
    await voter(ana, "osm-node-2", false, LOIN);
    await voter(bob, "osm-node-2", false, LOIN);
    expect((await contributions(ana)).statuts["osm-node-2"]).toBe("masquee");
    await voter(cleo, "osm-node-2", true, LOIN);
    await voter(modo, "osm-node-2", true, LOIN);
    expect((await contributions(ana)).statuts["osm-node-2"]).toBe("verifiee");
  });

  test("les votes de plus de 90 jours ne comptent plus", async () => {
    await voter(ana, "osm-node-1", false);
    await voter(bob, "osm-node-1", false);
    vieillir(91);
    sql("select prive.recalculer_statuts()");
    expect((await contributions(ana)).statuts).toEqual({});
  });

  test("la décision d'un modérateur prime, et s'annule", async () => {
    await voter(ana, "osm-node-1", false);
    await voter(bob, "osm-node-1", false);
    const decider = (d: string) => rpc(modo, "moderer", { p_objet: "camera", p_cible: "osm-node-1", p_decision: d });
    expect(await decider("verifiee")).toBe("ok");
    await voter(cleo, "osm-node-1", false);
    expect((await contributions(ana)).statuts["osm-node-1"]).toBe("verifiee");
    expect(await decider("votes")).toBe("ok");
    expect((await contributions(ana)).statuts["osm-node-1"]).toBe("masquee");
    expect(await decider("n'importe quoi")).toBe("decision");
  });
});

describe("ajouts et corrections", () => {
  test("une caméra ajoutée est à confirmer ; celle d'un modérateur est vérifiée", async () => {
    const a = await ajouter(ana);
    expect(a.resultat).toBe("ok");
    const m = await ajouter(modo, { p_lon: 5.729 });
    const { ajouts } = await contributions(bob);
    expect(Object.fromEntries(ajouts.map((x) => [x.id, x.statut]))).toEqual({ [a.id]: "a_confirmer", [m.id]: "verifiee" });
    expect(JSON.stringify(ajouts)).not.toMatch(/Ana|auteur/);
  });

  test("ajouts invalides refusés", async () => {
    expect((await ajouter(ana, { p_lon: 4.83, p_lat: 45.76 })).resultat).toBe("hors_ville");
    expect((await ajouter(ana, { p_type: "drone" })).resultat).toBe("invalide");
    expect((await ajouter(ana, { p_direction: 400 })).resultat).toBe("invalide");
    expect((await ajouter(ana, { p_support: "x".repeat(200) })).resultat).toBe("invalide");
    await ajouter(ana);
    expect((await ajouter(bob)).resultat).toBe("doublon");
  });

  test("on ne vote pas pour sa propre caméra", async () => {
    const { id } = await ajouter(ana, { p_lon: 5.7280 });
    const la = { p_lon: 5.7280, p_lat: 45.1905, p_precision: 5 };
    expect(await voter(ana, id, true, la)).toBe("auteur");
    expect(await voter(bob, id, true, la)).toBe("ok");
    expect(await voter(cleo, id, true, la)).toBe("ok");
    expect((await contributions(ana)).ajouts[0].statut).toBe("verifiee");
  });

  test("trop d'ajouts dans la journée", async () => {
    sql("insert into prive.cameras (lon, lat, type, auteur) select 5.70 + n * 0.0001, 45.18, 'dome', (select id from prive.profils where pseudo = 'Ana') from generate_series(1, 30) n");
    expect((await ajouter(ana)).resultat).toBe("trop");
  });

  test("une correction s'applique à 2 confirmations sur place, pas avant", async () => {
    const corriger = { p_camera: "osm-node-1", p_type: "fixe", p_direction: 180, p_lon: null, p_lat: null, p_support: null };
    expect(await rpc(ana, "proposer_correction", corriger)).toBe("ok");
    const [p] = (await fiche(bob, "osm-node-1")).propositions;
    expect(p).toMatchObject({ direction: 180, confirmations: 0 });
    const confirmer = (c: SupabaseClient, lieu: object = ICI) => rpc(c, "confirmer_correction", { p_proposition: p.id, ...lieu });
    expect(await confirmer(ana)).toBe("auteur");
    expect(await confirmer(bob, LOIN)).toBe("loin");
    expect(await confirmer(bob)).toBe("ok");
    expect(await confirmer(bob)).toBe("deja");
    expect((await contributions(bob)).corrections).toEqual([]);
    expect(await confirmer(cleo)).toBe("ok");
    expect((await contributions(bob)).corrections).toMatchObject([{ camera: "osm-node-1", direction: 180, lon: null }]);
    expect((await fiche(bob, "osm-node-1")).propositions).toEqual([]);
  });

  test("une correction de position déplace l'endroit où l'on vote, sans pouvoir sauter la ville", async () => {
    const deplacer = (p_lon: number) => rpc(ana, "proposer_correction", { p_camera: "osm-node-1", p_type: null, p_direction: null, p_lon, p_lat: 45.1905, p_support: null });
    expect(await deplacer(5.74)).toBe("trop_loin");
    expect(await deplacer(5.7280)).toBe("ok");
    const [p] = (await rpc<any>(modo, "file_moderation")).propositions;
    expect(await rpc(modo, "moderer", { p_objet: "proposition", p_cible: p.id, p_decision: "accepter" })).toBe("ok");
    expect(await voter(bob, "osm-node-1", true)).toBe("loin");
    expect(await voter(bob, "osm-node-1", true, { ...ICI, p_lon: 5.7280 })).toBe("ok");
  });

  test("une correction vide est refusée", async () => {
    expect(await rpc(ana, "proposer_correction", { p_camera: "osm-node-1", p_type: null, p_direction: null, p_lon: null, p_lat: null, p_support: null })).toBe("invalide");
  });
});

describe("j'aime, commentaires, signalements", () => {
  test("un j'aime par compte, et il se retire", async () => {
    await rpc(ana, "aimer", { p_camera: "osm-node-1", p_oui: true });
    await rpc(ana, "aimer", { p_camera: "osm-node-1", p_oui: true });
    expect(await fiche(ana, "osm-node-1")).toMatchObject({ aimes: 1, j_aime: true });
    expect(await fiche(bob, "osm-node-1")).toMatchObject({ aimes: 1, j_aime: false });
    await rpc(ana, "aimer", { p_camera: "osm-node-1", p_oui: false });
    expect(await fiche(ana, "osm-node-1")).toMatchObject({ aimes: 0, j_aime: false });
  });

  test("un commentaire signalé passe en modération, puis disparaît ou revient", async () => {
    expect(await rpc(ana, "commenter", { p_camera: "osm-node-1", p_texte: "  <img src=x onerror=alert(1)>  " })).toBe("ok");
    expect(await rpc(ana, "commenter", { p_camera: "osm-node-1", p_texte: "   " })).toBe("invalide");
    expect(await rpc(ana, "commenter", { p_camera: "osm-node-1", p_texte: "x".repeat(501) })).toBe("invalide");
    const [c] = (await fiche(bob, "osm-node-1")).commentaires;
    expect(c).toMatchObject({ pseudo: "Ana", texte: "<img src=x onerror=alert(1)>", a_moi: false });
    expect((await rpc<any>(modo, "file_moderation")).commentaires).toEqual([]);
    expect(await rpc(bob, "signaler", { p_commentaire: c.id })).toBe("ok");
    expect((await rpc<any>(modo, "file_moderation")).commentaires).toMatchObject([{ id: c.id, signalements: 1 }]);
    const moderer = (d: string) => rpc(modo, "moderer", { p_objet: "commentaire", p_cible: c.id, p_decision: d });
    await moderer("masquer");
    expect((await fiche(bob, "osm-node-1")).commentaires).toEqual([]);
    expect((await rpc<any>(modo, "file_moderation")).commentaires).toEqual([]);
    await moderer("retablir");
    expect((await fiche(bob, "osm-node-1")).commentaires).toHaveLength(1);
  });

  test("on retire son propre commentaire, pas celui des autres", async () => {
    await rpc(ana, "commenter", { p_camera: "osm-node-1", p_texte: "oups" });
    const [c] = (await fiche(ana, "osm-node-1")).commentaires;
    expect(c.a_moi).toBe(true);
    expect((await bob.rpc("moderer", { p_objet: "commentaire", p_cible: c.id, p_decision: "masquer" })).error).not.toBeNull();
    expect(await rpc(ana, "moderer", { p_objet: "commentaire", p_cible: c.id, p_decision: "masquer" })).toBe("ok");
    expect((await fiche(ana, "osm-node-1")).commentaires).toEqual([]);
    expect((await ana.rpc("moderer", { p_objet: "commentaire", p_cible: c.id, p_decision: "retablir" })).error).not.toBeNull();
  });
});

describe("photos", () => {
  const image = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
  const moi = async (c: SupabaseClient) => (await c.auth.getUser()).data.user!.id;

  test("visible des autres seulement une fois validée", async () => {
    const chemin = `${await moi(ana)}/a.jpg`;
    expect((await ana.storage.from("photos").upload(chemin, image())).error).toBeNull();
    expect(await rpc(ana, "ajouter_photo", { p_camera: "osm-node-1", p_chemin: chemin })).toBe("ok");
    expect((await bob.storage.from("photos").download(chemin)).error).not.toBeNull();
    expect((await client().storage.from("photos").download(chemin)).error).not.toBeNull();
    expect((await modo.storage.from("photos").download(chemin)).error).toBeNull();
    expect((await fiche(bob, "osm-node-1")).photos).toEqual([]);
    const [p] = (await rpc<any>(modo, "file_moderation")).photos;
    expect(await rpc(modo, "moderer", { p_objet: "photo", p_cible: p.id, p_decision: "valider" })).toBe("ok");
    expect((await bob.storage.from("photos").download(chemin)).error).toBeNull();
    expect((await fiche(bob, "osm-node-1")).photos).toEqual([chemin]);
  });

  test("ni dossier d'autrui, ni photo d'autrui, ni autre format", async () => {
    const chezBob = `${await moi(bob)}/vol.jpg`;
    expect((await ana.storage.from("photos").upload(chezBob, image())).error).not.toBeNull();
    await bob.storage.from("photos").upload(chezBob, image());
    expect(await rpc(ana, "ajouter_photo", { p_camera: "osm-node-1", p_chemin: chezBob })).toBe("invalide");
    expect((await ana.storage.from("photos").upload(`${await moi(ana)}/x.html`, new Blob(["<script>"], { type: "text/html" }))).error).not.toBeNull();
  });
});

describe("administration", () => {
  test("une invitation créée par un modérateur marche, et ne donne pas de pouvoir", async () => {
    const code = await rpc<string>(modo, "creer_invitation", { p_usages: 2, p_jours: 7 });
    expect(code).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){2}$/);
    const c = client();
    expect((await inscrire(c, "Eva", code)).error).toBeNull();
    expect(await rpc(c, "mon_profil")).toMatchObject({ role: "utilisateur" });
  });

  test("suspendre un membre, nommer un modérateur : réservé et borné", async () => {
    const compte = (c: SupabaseClient, p_cible: string, p_decision: string) => c.rpc("moderer", { p_objet: "compte", p_cible, p_decision });
    expect((await compte(modo, "Bob", "suspendre")).data).toBe("ok");
    expect((await bob.rpc("contributions")).error).not.toBeNull();
    expect((await compte(modo, "Bob", "retablir")).data).toBe("ok");
    expect((await compte(modo, "Admin", "suspendre")).data).toBe("interdit");
    expect((await compte(modo, "Bob", "moderateur")).data).toBe("interdit");
    expect((await compte(admin, "Bob", "moderateur")).data).toBe("ok");
    expect((await compte(admin, "Bob", "utilisateur")).data).toBe("ok");
    expect((await compte(admin, "Admin", "suspendre")).data).toBe("interdit");
  });

  test("chaque décision laisse une trace", async () => {
    await rpc(modo, "moderer", { p_objet: "camera", p_cible: "osm-node-1", p_decision: "retiree" });
    expect(sql("select objet || ' ' || cible || ' ' || decision from prive.journal")).toBe("camera osm-node-1 retiree");
  });

  test("un import OSM presque vide est ignoré", () => {
    expect(() => sql(`select prive.charger_osm('{"features":[]}'::jsonb)`)).toThrow();
    expect(sql("select count(*) from prive.cameras_osm where presente")).toBe("2");
  });
});
