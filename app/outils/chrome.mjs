// Un vrai Chrome sans écran, piloté pour les essais. Arguments : <adresse de l'app> <dossier des captures>
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const [url, dossier] = process.argv.slice(2);
mkdirSync(dossier, { recursive: true });
const PORT = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn(process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(tmpdir(), `am-${PORT}`)}`,
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--no-first-run", "about:blank",
], { stdio: "ignore" });
export const pause = (ms) => new Promise((r) => setTimeout(r, ms));

let cible;
for (let i = 0; i < 100 && !cible; i++) {
  await pause(200);
  cible = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page")).catch(() => null);
}
const ws = new WebSocket(cible.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0;
const attente = new Map();
export const hotes = new Set();
export const erreurs = [];
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) return attente.get(m.id)?.(m);
  if (m.method === "Network.requestWillBeSent" && /^http/.test(m.params.request.url)) hotes.add(new URL(m.params.request.url).host);
  if (m.method === "Network.responseReceived" && m.params.response.status >= 400) erreurs.push(`${m.params.response.status} ${m.params.response.url}`);
  if (m.method === "Runtime.exceptionThrown") erreurs.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") erreurs.push(m.params.args.map((a) => a.description ?? a.value).join(" "));
};
export const cdp = (method, params = {}) => new Promise((ok, ko) => {
  attente.set(++n, (m) => (m.error ? ko(new Error(`${method} ${m.error.message}`)) : ok(m.result)));
  ws.send(JSON.stringify({ id: n, method, params }));
});
export const js = async (expression) => {
  const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? expression);
  return r.result.value;
};
export const jusque = async (condition, quoi) => {
  for (let i = 0; i < 150; i++) { if (await js(condition)) return; await pause(200); }
  throw new Error(`jamais arrivé : ${quoi}`);
};
export const etre = (lon, lat, accuracy = 8) => cdp("Emulation.setGeolocationOverride", { longitude: lon, latitude: lat, accuracy });
export const fermer = (vue) => js(`document.querySelector("#vue-${vue} [data-fermer]").click()`);
export const visible = (id) => `!document.getElementById("${id}").hidden && document.getElementById("${id}").offsetParent !== null`;
export const texte = (id) => js(`document.getElementById("${id}").innerText.trim().replace(/\\s+/g, " ")`);
export const clic = (id) => js(`document.getElementById("${id}").click()`);
export const taper = async (t) => { await js(`document.getElementById("saisie").focus()`); await cdp("Input.insertText", { text: t }); };
export const toucher = async (x, y) => {
  for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
};
let dimensions = "";
export const taille = () => dimensions;
export const photo = async (nom) => {
  await pause(3500);
  const fantomes = await js(`[...document.querySelectorAll("[hidden]")].filter((e) => e.getClientRects().length).map((e) => e.id || e.className).join(", ")`);
  if (fantomes) verifier(false, `${nom} : masqués mais visibles : ${fantomes}`);
  const { data } = await cdp("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(dossier, `${nom}-${dimensions}.png`), Buffer.from(data, "base64"));
};
export const verifier = (ok, quoi) => { console.log(ok ? "ok  " : "KO  ", quoi); if (!ok) process.exitCode = 1; };

const origin = new URL(url).origin;
export const ouvrir = async (l, h, position) => {
  dimensions = `${l}x${h}`;
  await cdp("Emulation.setDeviceMetricsOverride", { width: l, height: h, deviceScaleFactor: 2, mobile: l < 700 });
  await cdp("Browser.setPermission", { permission: { name: "geolocation" }, setting: position ? "granted" : "denied", origin });
  if (position) await cdp("Emulation.setGeolocationOverride", { longitude: position[0], latitude: position[1], accuracy: position[2] ?? 8 });
  await cdp("Page.navigate", { url: "about:blank" });
  await cdp("Page.navigate", { url });
  await jusque(`document.getElementById("vue-accueil")?.offsetParent != null && !document.body.classList.contains("sans-carte")`, "chargement");
};
export function fermerChrome() {
  chrome.kill();
  setTimeout(() => process.exit(), 300);
}

await Promise.all([cdp("Page.enable"), cdp("Network.enable"), cdp("Runtime.enable")]);
