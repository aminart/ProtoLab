import { readFileSync } from "node:fs";
import { card, expect, shown, test } from "./protolab";

test("le fichier exporté s’ouvre hors connexion, avec ses réglages dans l’adresse", async ({ page, context, shop }) => {
  await context.setOffline(true);
  await page.goto(`${shop.files.prototype}?scenario=empty`);
  await expect(page).toHaveTitle(/Pépinière/);
  await expect(shown(page).getByText("Bienvenue à la pépinière")).toBeVisible();
  await page.getByRole("button", { name: "Options de l’essai" }).click();
  await expect(page.getByLabel("Situation")).toHaveValue("empty");
});

test("le participant passe son test, et ses résultats reviennent dans ProtoLab", async ({ page, shop }) => {
  await page.goto(shop.files.test);
  await expect(page.getByText("Achetez un cactus.")).toBeVisible();
  await page.getByRole("button", { name: "Commencer" }).click();
  await shown(page).getByLabel("Rechercher").fill("mot-tapé");
  await shown(page).getByLabel("Rechercher").fill("cactus");
  await shown(page).getByText("Nos plantes").click();
  await card(page, "Cactus").click();
  await shown(page).getByRole("button", { name: "Ajouter au panier" }).click();
  await shown(page).getByRole("button", { name: "Commander" }).click();
  await expect(shown(page).getByText("Merci pour votre commande")).toBeVisible();
  await page.getByRole("button", { name: "J’ai terminé" }).click();

  await page.getByLabel("Qu’est-ce qui vous a gêné ?").fill("Rien");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Télécharger mes résultats" }).click();
  const file = await (await download).path();
  const said = readFileSync(file, "utf8");
  // What is typed never leaves, only the name of the field.
  expect(said).not.toContain("mot-tapé");
  const results = JSON.parse(said);
  const seen: { type: string; screen: string }[] = results.events;
  expect(results).toMatchObject({ format: "protolab-resultats", comment: "Rien" });
  expect(seen.filter((event) => event.type === "screen").map((event) => results.screens[event.screen])).toEqual(["Boutique", "Fiche plante", "Panier", "Commande confirmée"]);
  expect(seen).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: "input", label: "Rechercher" }),
    expect.objectContaining({ type: "miss", label: "Nos plantes" }),
    expect.objectContaining({ type: "goal", screen: shop.screens["Commande confirmée"] }),
    expect.objectContaining({ type: "task_end", gave_up: false }),
  ]));

  const back = await shop.api.post(`/api/projects/${shop.id}/results`, { multipart: { files: { name: "resultats.json", mimeType: "application/json", buffer: Buffer.from(said) } } });
  expect(back.ok(), await back.text()).toBe(true);
});

test("le test interrompu reprend à la même tâche", async ({ page, shop }) => {
  await page.goto(shop.files.test);
  await page.getByRole("button", { name: "Commencer" }).click();
  await card(page, "Cactus").click();
  await expect(shown(page).getByText("Cactus cierge")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Reprenez où vous en étiez")).toBeVisible();
  await page.getByRole("button", { name: "Reprendre" }).click();
  await expect(shown(page).getByText("Nos plantes")).toBeVisible();
});

test("le fichier pour avis garde un commentaire à l’endroit touché", async ({ page, shop }) => {
  await page.goto(shop.files.review);
  await page.getByRole("button", { name: "Commenter" }).click();
  // The layer that picks a place covers the mockup.
  const title = (await shown(page).getByText("Bienvenue à la pépinière").boundingBox())!;
  await page.mouse.click(title.x + 20, title.y + 10);
  await page.getByLabel("Votre commentaire").fill("Titre trop long");
  await page.getByLabel("Votre nom").fill("Léa Test");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("button", { name: "Commentaire 1" })).toBeVisible();
  await page.getByRole("button", { name: "Envoyer (1)" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Télécharger mes commentaires" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("commentaires-lea-test.json");
  const { comments } = JSON.parse(readFileSync(await file.path(), "utf8"));
  expect(comments).toMatchObject([{ screen: shop.screens.Connexion, text: "Titre trop long" }]);
  expect(comments[0].y).toBeGreaterThan(0.08);
  expect(comments[0].y).toBeLessThan(0.15);
});
