import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** « police.woff2?inline » : la police dans le code même. Le cadre isolé des composants React ne peut rien charger. */
const inlineFonts: Plugin = {
  name: "inline-fonts",
  enforce: "pre",
  load(id) {
    if (!id.endsWith(".woff2?inline")) return null;
    return `export default "data:font/woff2;base64,${readFileSync(id.slice(0, -"?inline".length)).toString("base64")}"`;
  },
};

export default defineConfig({
  plugins: [inlineFonts, react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:8030", "/health": "http://127.0.0.1:8030" },
    // src/lib/version.ts lit le fichier VERSION à la racine du dépôt, un niveau au-dessus du frontend.
    fs: { allow: [".."] },
  },
});
