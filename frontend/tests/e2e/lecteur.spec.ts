import { PLACES, card, expect, makeShop, shown, signIn, test } from "./protolab";

for (const [place, open] of PLACES) test.describe(`Le lecteur ${place}`, () => {
  test.beforeEach(async ({ page, shop }) => { await open(page, shop); });

  test("refuse un formulaire incomplet, puis laisse passer", async ({ page }) => {
    await shown(page).getByRole("button", { name: "Se connecter" }).click();
    await expect(shown(page).getByText("Ce champ est obligatoire.")).toHaveCount(2);
    await shown(page).getByLabel("E-mail").fill("lea");
    await shown(page).getByLabel("Mot de passe *").fill("secret-123");
    await expect(shown(page).getByText("Ce champ est obligatoire.")).toHaveCount(0);
    await expect(shown(page).getByText("Saisissez une adresse e-mail valide.")).toBeVisible();
    await signIn(page);
  });

  test("masque le mot de passe, et le montre à la demande", async ({ page }) => {
    const password = shown(page).getByLabel("Mot de passe *");
    await password.fill("secret-123");
    await expect(password).toHaveAttribute("type", "password");
    await shown(page).getByRole("button", { name: "Afficher le mot de passe" }).click();
    await expect(password).toHaveAttribute("type", "text");
  });

  test("cherche dans la liste", async ({ page }) => {
    await signIn(page);
    await shown(page).getByLabel("Rechercher").fill("fougere");
    await expect(card(page, "Fougère")).toBeVisible();
    await expect(card(page, "Cactus")).toHaveCount(0);
    await shown(page).getByLabel("Rechercher").fill("baobab");
    await expect(shown(page).getByText("Aucun résultat")).toBeVisible();
  });

  test("ouvre la fiche de l’élément choisi, et revient", async ({ page }) => {
    await signIn(page);
    await card(page, "Olivier nain").click();
    await expect(shown(page).getByText("Olivier nain")).toBeVisible();
    await expect(shown(page).getByText("40 €")).toBeVisible();
    await shown(page).getByText("Retour").click();
    await expect(shown(page).getByText("Nos plantes")).toBeVisible();
    await card(page, "Cactus").click();
    await expect(shown(page).getByText("Cactus cierge")).toBeVisible();
  });

  test("remplit le panier, suit le total et applique la règle", async ({ page }) => {
    await signIn(page);
    const add = async (name: string) => {
      await card(page, name).click();
      await shown(page).getByRole("button", { name: "Ajouter au panier" }).click();
      await expect(shown(page).getByText("Votre panier")).toBeVisible();
    };
    await add("Cactus");
    await expect(shown(page).getByText("Total : 8 €")).toBeVisible();
    await page.getByRole("button", { name: "Boutique" }).click();
    await add("Olivier");
    await expect(shown(page).getByText("Total : 48 €")).toBeVisible();
    await shown(page).getByRole("button", { name: "Commander" }).click();
    await expect(page.getByRole("status").getByText("Une plante par commande")).toBeVisible();
    await expect(shown(page).getByText("Votre panier")).toBeVisible();
  });

  test("garde les données au rechargement, jamais le mot de passe, jusqu’à la réinitialisation", async ({ page }) => {
    await signIn(page);
    await card(page, "Cactus").click();
    await shown(page).getByRole("button", { name: "Ajouter au panier" }).click();
    await expect(shown(page).getByText("Total : 8 €")).toBeVisible();
    const memory = () => page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("protolab:Pépinière")).map(([, value]) => String(value)).join());
    // What was added is kept a moment later.
    await expect.poll(memory).toContain('"panier":[{');
    expect(await memory()).toContain("lea@exemple.fr");
    expect(await memory()).not.toContain("secret-123");

    await page.reload();
    await expect(shown(page).getByLabel("E-mail")).toHaveValue("lea@exemple.fr");
    await expect(shown(page).getByLabel("Mot de passe *")).toHaveValue("");
    await page.getByRole("button", { name: "Options de l’essai" }).click();
    await page.getByRole("button", { name: "Panier", exact: true }).last().click();
    await expect(shown(page).getByText("Total : 8 €")).toBeVisible();

    await page.getByRole("button", { name: "Réinitialiser" }).click();
    await page.getByRole("button", { name: "Confirmer la réinitialisation" }).click();
    await expect(shown(page).getByLabel("E-mail")).toHaveValue("");
  });

  test("joue les scénarios « listes vides » et « service en panne »", async ({ page }) => {
    await page.getByRole("button", { name: "Options de l’essai" }).click();
    await page.getByLabel("Situation").selectOption("empty");
    await signIn(page);
    await expect(shown(page).getByText("Aucun élément")).toBeVisible();
    await page.getByLabel("Situation").selectOption("error");
    await expect(shown(page).getByText("Impossible de charger les données.")).toBeVisible();
  });

  test("se parcourt au clavier", async ({ page }) => {
    await signIn(page);
    await card(page, "Olivier").focus();
    await page.keyboard.press("Enter");
    await expect(shown(page).getByText("Olivier nain")).toBeVisible();
  });
});

test("un projet s’ouvre toujours dans l’éditeur, où un clic sélectionne au lieu d’activer", async ({ page, shop }) => {
  // Its own project: opened for the first time.
  const { id, screens } = await makeShop(shop.api);
  await page.goto(`/#/projet/${id}/prototype/ecrans/${screens.Connexion}`);
  const canvas = page.getByRole("main").locator(".pl-edit").first();
  const button = canvas.locator('[data-pl-id="1:5"]');
  await button.click();
  await expect(button).toHaveCSS("outline-style", "solid");
  await expect(page.getByRole("button", { name: "Quitter" })).toHaveCount(0);
  await expect(canvas.getByText("Bienvenue à la pépinière")).toBeVisible();
});
