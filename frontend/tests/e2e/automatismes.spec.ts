import type { Page } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { card, expect, makeShop, shown, signIn, test, type Shop } from "./protolab";

/** What each test turns off stays in its own project. */
let mine: Shop;
test.beforeEach(async ({ shop }) => { mine = await makeShop(shop.api); });

const panel = (page: Page) => page.getByRole("complementary", { name: "Réglages de l’élément" });
const editor = async (page: Page, screen: string) => {
  // The first opening goes straight to the prototype.
  await page.addInitScript((id) => window.localStorage.setItem(`protolab:v1:direct-opened:${id}`, "1"), mine.id);
  await page.goto(`/#/projet/${mine.id}/prototype/ecrans/${mine.screens[screen]}`);
};
const families = async (page: Page) => {
  await page.getByRole("button", { name: "Autres actions" }).click();
  await page.getByRole("button", { name: "Automatismes" }).click();
};

test("l’élément dit pourquoi il réagit ; désactivé, il redevient comme dessiné, et « Annuler » le remet", async ({ page }) => {
  await editor(page, "Connexion");
  await page.locator(".pl-root").getByText("Se connecter").click();
  const box = panel(page).getByRole("checkbox", { name: /Vérifie les champs avant de continuer/ });
  await expect(box).toBeChecked();
  await expect(panel(page).getByText("« Se connecter » est écrit sur un bouton, dans un écran avec des champs.")).toBeVisible();
  await box.click();
  await expect(box).not.toBeChecked();
  await page.goto(`/#/projet/${mine.id}/essai`);
  await shown(page).getByRole("button", { name: "Se connecter" }).click();
  await expect(shown(page).getByText("Nos plantes")).toBeVisible();
  await page.getByRole("button", { name: "Quitter" }).click();
  await page.getByRole("button", { name: "Annuler : Automatisme modifié" }).click();
  await page.locator(".pl-root").getByText("Se connecter").click();
  await expect(box).toBeChecked();
});

test("« Automatismes » coupe une famille partout et mène à ses éléments", async ({ page }) => {
  await editor(page, "Connexion");
  await families(page);
  await expect(page.getByRole("checkbox", { name: "Listes et tableaux" })).toBeChecked();
  await page.getByRole("button", { name: /^Listes et tableaux :/ }).click();
  await page.getByRole("button", { name: /^Liste.*Boutique/ }).click();
  await expect(panel(page).getByRole("checkbox", { name: /Liste de données/ })).toBeChecked();
  await families(page);
  await page.getByRole("checkbox", { name: "Listes et tableaux" }).click();
  await expect(page.getByRole("checkbox", { name: "Listes et tableaux" })).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(panel(page).getByRole("checkbox", { name: /Liste de données/ })).toBeDisabled();
  await expect(panel(page).getByText("Désactivé pour tout le prototype, dans « Automatismes ».").first()).toBeVisible();
});

test("« Pourquoi ? » explique la dernière réaction et la désactive, dans l’essai et le fichier exporté", async ({ page }, info) => {
  await page.goto(`/#/projet/${mine.id}/essai`);
  await signIn(page);
  await card(page, "Olivier nain").click();
  await expect(shown(page).getByText("40 €")).toBeVisible();
  await page.getByRole("button", { name: "Pourquoi ?" }).click();
  const box = page.getByRole("checkbox", { name: /Suit l’élément choisi/ });
  await expect(box).toBeChecked();
  await box.click();
  await expect(shown(page).getByText("Fougère de Boston")).toBeVisible();
  await expect(shown(page).getByText("12 €")).toBeVisible();
  await expect(box).not.toBeChecked();

  const file = info.outputPath("prototype.html");
  const { writeFileSync } = await import("node:fs");
  writeFileSync(file, await (await mine.api.get(`/api/projects/${mine.id}/export`)).body());
  await page.goto(pathToFileURL(file).href);
  await signIn(page);
  await expect(page.getByRole("button", { name: "Session" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pourquoi ?" })).toHaveCount(0);
  await card(page, "Olivier nain").click();
  await expect(shown(page).getByText("Fougère de Boston")).toBeVisible();
});
