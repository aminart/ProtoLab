/** Des composants React importés une fois dans le design system, posés dans un projet puis reliés dans un autre. */
import type { Page } from "@playwright/test";
import { expect, test } from "./protolab";

const file = (name: string, content: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(content) });
const FILES = [
  file("Bouton.tsx", `import { tone } from "@/ton";\nexport function Bouton({ label = "Valider", variant = "primary" }: { label?: string; variant?: "primary" | "secondary" }) { return <button className="ds" style={{ color: tone }}>{label}</button>; }`),
  file("ton.ts", `export const tone = "rgb(1, 2, 3)";`),
  file("base.css", ".ds { border-radius: 7px }"),
];
const inFrame = (page: Page, text: string) => page.frameLocator('iframe[title="Bouton"]').first().getByRole("button", { name: text });

test.describe.configure({ mode: "serial" }); // One design system for the whole app.

test("un composant importé dans le design system sert dans tous les projets", async ({ page, shop }) => {
  const make = async (name: string) => {
    const { id } = await (await shop.api.post("/api/projects", { data: { name } })).json() as { id: string };
    await shop.api.post(`/api/projects/${id}/free-screens`, { data: { name: "Accueil" } });
    // Its own file of the same name is not mixed up with that of the design system.
    await shop.api.post(`/api/projects/${id}/react/files`, { data: { files: [{ path: "ton.ts", source: "export const tone = 'red'", code: "exports.tone = 'red'" }] } });
    return id;
  };
  const projects = [await make("Un"), await make("Deux")];

  await page.goto("/?page=libraries");
  await page.locator("input[type=file]").first().setInputFiles(FILES);
  await expect(page.getByText("3 fichiers React importés, 1 composant trouvé.")).toBeVisible();

  for (const id of projects) {
    await page.goto(`/#/projet/${id}/prototype/composants`);
    await page.getByRole("button", { name: /^Bouton.*Design system/ }).click();
    await expect(inFrame(page, "Valider")).toHaveCSS("color", "rgb(1, 2, 3)");
    await expect(inFrame(page, "Valider")).toHaveCSS("border-radius", "7px");
  }

  // Changed from a project, it changes for all; nothing to undo in this project.
  await page.getByRole("button", { name: "Modifier", exact: true }).click();
  const code = page.getByLabel("Code du composant");
  await expect(page.getByText("il changera dans tous vos projets")).toBeVisible();
  await code.fill((await code.inputValue()).replace('"Valider"', '"Confirmer"'));
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("« Bouton » enregistré.")).toBeVisible();
  await page.goto(`/#/projet/${projects[0]}/prototype/composants`);
  await page.getByRole("button", { name: /^Bouton.*Design system/ }).click();
  await expect(inFrame(page, "Confirmer")).toBeVisible();

  await page.getByRole("navigation", { name: "Composants" }).getByRole("button", { name: "Design system", exact: true }).click();
  await page.getByText("3 fichiers", { exact: true }).click();
  await page.getByRole("button", { name: "Tout retirer" }).click();
  await page.getByRole("button", { name: "Retirer", exact: true }).last().click();
  await expect(page.getByRole("navigation", { name: "Composants" }).getByText(/Design system ·/)).toHaveCount(0);
});

test("un design system en plusieurs fichiers s’importe en plusieurs fois", async ({ page, shop }) => {
  await page.goto("/?page=libraries");
  const input = page.locator("input[type=file]").first();
  const card = file("Carte.tsx", `import { fond } from "../../tokens/couleurs";\nimport textes from "./textes.json";\nimport "./carte.css";\nexport function Carte() { return <p className="carte" style={{ color: fond }}>{textes.titre}</p>; }`);
  const tokens = file("tokens.json", JSON.stringify({ color: { marque: { $type: "color", $value: "#0f766e" } } }));

  // Code and colours in one go: each goes where it belongs, and what is missing is said.
  await input.setInputFiles([card, tokens]);
  await expect(page.getByText(/1 fichier React importé, 1 composant trouvé\. 1 fichier Figma importé\./)).toBeVisible();
  const react = page.getByRole("region", { name: "React" });
  await expect(react.getByText("Fichiers manquants, à ajouter :")).toBeVisible();
  await expect(react.getByRole("status")).toContainText("../../tokens/couleurs");
  await expect(page.getByText("#0f766e")).toBeVisible();

  // The rest later, chosen one by one: found again without its folders.
  await input.setInputFiles([file("couleurs.ts", 'export const fond = "rgb(4, 5, 6)";'), file("textes.json", '{"titre":"Bonjour"}'), file("carte.css", ".carte{font-weight:700}")]);
  await expect(page.getByText(/3 fichiers React importés/)).toBeVisible();
  await expect(react.getByRole("status")).toHaveCount(0);
  await expect(react.getByText("4 fichiers", { exact: true })).toBeVisible();
  await input.setInputFiles([tokens]);
  await expect(page.getByText(/1 ancien fichier remplacé \(tokens\.json\)/)).toBeVisible();

  const { id } = await (await shop.api.post("/api/projects", { data: { name: "Trois" } })).json() as { id: string };
  await shop.api.post(`/api/projects/${id}/free-screens`, { data: { name: "Accueil" } });
  await page.goto(`/#/projet/${id}/prototype/composants`);
  await page.getByRole("button", { name: /^Carte.*Design system/ }).click();
  const shown = page.frameLocator('iframe[title="Carte"]').first().getByText("Bonjour");
  await expect(shown).toHaveCSS("color", "rgb(4, 5, 6)");
  await expect(shown).toHaveCSS("font-weight", "700");
  await shop.api.delete("/api/libraries/react/files");
  await shop.api.delete("/api/libraries/global");
});
