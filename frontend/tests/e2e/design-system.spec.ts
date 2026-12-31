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
  await page.getByRole("region", { name: "React" }).locator("input[type=file]").first().setInputFiles(FILES);
  await expect(page.getByText("3 fichiers importés, 1 composant trouvé.")).toBeVisible();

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
