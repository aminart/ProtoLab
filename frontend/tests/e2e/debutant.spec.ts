/** Le premier quart d'heure d'un designer : l'exemple, les liens proposés, les textes automatiques, ce qui reste à portée. */
import type { Page } from "@playwright/test";
import { expect, makeShop, test } from "./protolab";

const panel = (page: Page) => page.getByRole("complementary", { name: "Réglages de l’élément" });
const canvas = (page: Page) => page.getByRole("main").locator(".pl-root");

test("l’exemple s’ouvre dans l’éditeur, sur le premier écran", async ({ page }) => {
  await page.goto("/#/projets");
  await page.getByText("Comment obtenir ce fichier ?").click();
  await expect(page.getByText(/Sélectionnez vos écrans/)).toBeVisible();
  await page.getByRole("button", { name: "Essayer avec un exemple" }).click();
  await expect(canvas(page).getByText("Bienvenue à la pépinière")).toBeVisible();
  await expect(page.getByRole("button", { name: "Connexion", exact: true })).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("button", { name: "Essayer", exact: true })).toBeVisible();
});

const layer = (id: string, type: string, box: number[], extra: object) => ({ id, name: id, type, fills: [], absoluteBoundingBox: { x: box[0], y: box[1], width: box[2], height: box[3] }, ...extra });
const words = (id: string, characters: string, x: number, y: number) => layer(id, "TEXT", [x, y, 240, 20], { characters, style: { fontSize: 15 }, fills: [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 } }] });
/** Three screens; only their buttons say where they lead. */
const unlinked = {
  format: "figma-rest-export", version: 1, name: "Visites",
  nodes: Object.fromEntries(([["1:1", "Accueil", ["Réserver une visite", "Mon compte"]], ["2:1", "Réserver une visite", ["Retour"]], ["3:1", "Mon compte", ["Retour"]]] as const).map(([id, name, buttons], index) => [id, {
    components: {}, componentSets: {}, styles: {},
    document: { ...layer(id, "FRAME", [index * 500, 0, 390, 844], {}), name, children: [
      words(`${id}0`, `Écran ${name}`, index * 500 + 24, 40),
      ...buttons.map((label, at) => ({ ...layer(`${id}${at + 1}`, "FRAME", [index * 500 + 24, 120 + at * 80, 342, 48], { children: [words(`${id}${at + 1}9`, label, index * 500 + 40, 134 + at * 80)] }), name: "Button" })),
    ] },
  }])),
};

test("après l’import, les liens proposés attendent dans un bandeau ; la carte ne montre qu’eux", async ({ page, shop }) => {
  const { id } = await (await shop.api.post("/api/projects", { data: { name: "Visites" } })).json() as { id: string };
  await shop.api.post(`/api/projects/${id}/figma`, { multipart: { files: { name: "visites.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(unlinked)) } } });
  await page.goto(`/#/projet/${id}/prototype`);
  const banner = page.getByRole("region", { name: "Liens proposés" });
  await expect(banner.getByText(/liens proposés entre vos écrans/)).toBeVisible();
  // Not answered: still there when one comes back.
  await page.reload();
  await banner.getByRole("button", { name: "Voir" }).click();
  const map = page.getByRole("region", { name: "Relier les écrans" });
  await expect(map.getByRole("button", { name: /^Lien proposé : Réserver une visite/ })).toBeVisible();
  await map.getByRole("button", { name: /Prêt pour un test|À corriger/ }).click();
  await expect(map.getByRole("region", { name: "Prêt pour un test ?" })).toBeVisible();
  await map.getByRole("button", { name: "Plus tard" }).click();
  await banner.getByRole("button", { name: "Tout accepter" }).click();
  await expect(page.getByText(/liens ajoutés/)).toBeVisible();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(canvas(page).getByText("Écran Accueil")).toBeVisible();
  await expect(banner).toHaveCount(0);
});

test("écrire sur un texte automatique prévient, et « Annuler » le remet", async ({ page, shop }) => {
  const mine = await makeShop(shop.api);
  await page.goto(`/#/projet/${mine.id}/prototype/ecrans/${mine.screens.Panier}`);
  await canvas(page).getByText("Total : 20 €").dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("À payer plus tard");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^Ce (texte ne|changement retire)/)).toBeVisible();
  await expect(canvas(page).locator(".pl-text", { hasText: "À payer plus tard" })).toBeVisible();
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(canvas(page).locator(".pl-text", { hasText: "Total" })).toBeVisible();
});

test("un bloc ajouté se règle sans fermer la palette ; « Partager » et « + » vont à l’essentiel", async ({ page, shop }) => {
  const mine = await makeShop(shop.api);
  await page.goto(`/#/projet/${mine.id}/prototype/ecrans/${mine.screens.Connexion}`);
  await canvas(page).getByText("Bienvenue à la pépinière").click();
  await expect(panel(page).getByText("Le style (couleurs, police, tailles) se change dans Figma.")).toBeVisible();
  await page.getByRole("button", { name: "Ajouter à l’écran" }).click();
  await page.getByRole("button", { name: "Texte", exact: true }).click();
  const settings = page.getByRole("region", { name: "Réglages du bloc ajouté" });
  await settings.getByRole("textbox", { name: "Texte" }).fill("Nouveau ici ?");
  await expect(canvas(page).getByText("Nouveau ici ?")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ajouter à l’écran" })).toBeVisible();

  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Nouvel écran/ })).toBeVisible();
  const files = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /^Importer des fichiers(?! : )/ }).click();
  await (await files).setFiles({ name: "villes.csv", mimeType: "text/csv", buffer: Buffer.from("nom,pays\nLyon,France\nTurin,Italie\n") });
  await expect(page.getByText("Fichiers importés.")).toBeVisible();

  await page.getByRole("button", { name: "Partager" }).click();
  for (const entry of ["Demander un avis", "Commentaires reçus", "Exporter en HTML", "Exporter le projet React"]) await expect(page.getByRole("button", { name: entry })).toBeVisible();
});
