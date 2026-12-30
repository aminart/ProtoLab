import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * Parcours complets, dans un vrai navigateur : le lecteur dans ProtoLab, et les fichiers HTML exportés
 * ouverts seuls. L'app compilée (npm run build) est servie par son vrai backend, sur un dossier vide.
 *
 *   PYTHON=/chemin/python npm run test:e2e
 */
const PORT = 8731;
// The workers read this file again: the folder is chosen once.
process.env.PROTOLAB_E2E_DIR ??= mkdtempSync(join(tmpdir(), "protolab-e2e-"));

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    trace: "retain-on-failure",
    // A browser already installed, instead of the one Playwright downloads.
    launchOptions: { executablePath: process.env.E2E_CHROMIUM || undefined },
  },
  projects: [
    { name: "ordinateur", use: { ...devices["Desktop Chrome"], locale: "fr-FR" }, testIgnore: /telephone/ },
    { name: "telephone", use: { ...devices["Pixel 7"], locale: "fr-FR" }, testMatch: /telephone/ },
  ],
  webServer: {
    command: `${process.env.PYTHON || "python"} launcher.py --port ${PORT} --no-browser`,
    cwd: "../backend",
    url: `http://127.0.0.1:${PORT}/health`,
    env: { PROTOLAB_CONFIG_DIR: process.env.PROTOLAB_E2E_DIR },
    reuseExistingServer: false,
  },
});
