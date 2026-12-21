import { createReadStream, existsSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { defineConfig, type Plugin } from "vite";

// En développement et en aperçu, le paquet construit par le pipeline est servi comme en ligne.
const PAQUET = process.env.PAQUET_DIR ?? "../dist/paquet";
const servirPaquet: Plugin = {
  name: "servir-paquet",
  configureServer: ({ middlewares }) => void middlewares.use("/paquet", repondre),
  configurePreviewServer: ({ middlewares }) => void middlewares.use("/paquet", repondre),
};
function repondre(req: { url?: string }, res: NodeJS.WritableStream & { statusCode: number }) {
  const chemin = join(PAQUET, normalize(decodeURI((req.url ?? "").split("?")[0])).replace(/^(\.\.[/\\])+/, ""));
  if (!existsSync(chemin) || !statSync(chemin).isFile()) {
    res.statusCode = 404;
    res.end();
    return;
  }
  createReadStream(chemin).pipe(res);
}

// Adresses relatives : GitHub Pages sert l'app dans un sous-dossier.
export default defineConfig({ base: "./", plugins: [servirPaquet], build: { chunkSizeWarningLimit: 1200 } });
