/** Le code d'un composant React, modifié dans l'éditeur, puis repris. */
import { expect, test } from "./protolab";

test("le code React remplacé revient avec « Annuler »", async ({ page, shop }) => {
  const { id } = await (await shop.api.post("/api/projects", { data: { name: "Composants" } })).json() as { id: string };
  const root = `/api/projects/${id}`;
  const old = "export function Puce() { return <b>avant</b>; }";
  await shop.api.post(`${root}/react/files`, { data: { files: [{ path: "Puce.tsx", source: old, code: "exports.Puce = () => null" }] } });
  const saved = async () => (await (await shop.api.get(`${root}/react/source?path=Puce.tsx`)).json() as { source: string }).source;

  // Without a screen, a project opens on its import.
  await shop.api.post(`${root}/free-screens`, { data: { name: "Accueil" } });
  await page.goto(`/#/projet/${id}/prototype/composants`);
  await page.getByText("1 fichier", { exact: true }).click();
  await page.getByRole("button", { name: "Puce.tsx", exact: true }).click();
  const code = page.getByLabel("Code du composant");
  await expect(code).toHaveValue(old);
  await code.fill(old.replace("avant", "après"));
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("« Puce » enregistré.")).toBeVisible();
  expect(await saved()).toContain("après");

  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(page.getByText("Annulé : Code React enregistré")).toBeVisible();
  expect(await saved()).toBe(old);
  await page.getByRole("button", { name: "Rétablir : Code React enregistré" }).click();
  await expect(page.getByText("Rétabli : Code React enregistré")).toBeVisible();
  expect(await saved()).toContain("après");
});
