// Imite le serveur des membres pour regarder leurs écrans sans Docker. Les règles, elles, se testent dans serveur/.
// node outils/faux-serveur.mjs <port>
import http from "node:http";

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const dans = (h) => Math.floor(Date.now() / 1000) + h * 3600;
const jeton = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "00000000-0000-4000-8000-000000000001", role: "authenticated", exp: dans(1) })}.x`;
const membre = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: "lea@angle-mort.invalid", user_metadata: {}, app_metadata: {}, created_at: "2026-12-01T10:00:00Z" };
const session = () => ({ access_token: jeton, token_type: "bearer", expires_in: 3600, expires_at: dans(1), refresh_token: "r", user: membre });
const camera = { id: "com-1", lon: 5.7281, lat: 45.1909, type: "fixe", direction: 200, support: "mur", statut: "a_confirmer" };
const correction = { id: "p1", type: "dome", direction: null, direction_inconnue: false, lon: null, lat: null, support: null, confirmations: 1 };
const REPONSES = {
  mon_profil: { pseudo: "Lea", role: "admin", suspendu: false },
  contributions: { ajouts: [camera], statuts: {}, corrections: [] },
  fiche: {
    oui: 3, non: 1, a_moi: false, a_vote: false, aimes: 4, j_aime: true, photos: [],
    commentaires: [{ id: "c1", pseudo: "Sami", texte: "Toujours là ce matin, au-dessus de la pharmacie.", le: "2026-12-20T10:00:00Z", a_moi: false }, { id: "c2", pseudo: "Lea", texte: "Elle pivote.", le: "2026-12-21T18:00:00Z", a_moi: true }],
    propositions: [{ ...correction, a_moi: false }],
  },
  file_moderation: {
    cameras: [{ ...camera, pseudo: "Sami", oui: 1, non: 0 }], propositions: [{ ...correction, camera: "com-1", pseudo: "Sami" }],
    commentaires: [{ id: "c3", camera: "com-1", texte: "n'importe quoi", pseudo: "Zed", signalements: 2 }], photos: [], appliquees: [],
    cachees: [{ id: "com-2", statut: "masquee", par_moderateur: false, lon: 5.729, lat: 45.191, oui: 0, non: 2 }],
  },
  creer_invitation: "abcd-efgh-jkmn", ajouter_camera: { resultat: "ok", id: "com-1" }, verifier_invitation: "ok",
};

http.createServer((q, r) => {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
  if (q.method === "OPTIONS") return r.writeHead(204, cors).end();
  const rpc = q.url.match(/rpc\/(\w+)/)?.[1];
  const corps = q.url.startsWith("/auth/v1/token") ? session() : rpc ? (REPONSES[rpc] ?? "ok") : {};
  q.resume().on("end", () => r.writeHead(200, cors).end(JSON.stringify(corps)));
}).listen(Number(process.argv[2]), "127.0.0.1");
