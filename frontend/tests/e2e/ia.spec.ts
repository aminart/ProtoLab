import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, request, test, type Page } from "@playwright/test";
import { makeShop, type Shop } from "./protolab";

/** Un modèle qui réfléchit, puis attend qu'on le laisse finir : chaque étape se voit. */
let model: Server;
let shop: Shop;
let finish: () => void = () => {};
let hungUp = false;
let answers = false;

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({}, info) => {
  model = createServer((asked, answer) => {
    if (asked.method === "GET") return void answer.end("{}");
    asked.resume();
    const say = (delta: object, finish_reason: string | null = null) => answer.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    answer.writeHead(200, { "Content-Type": "text/event-stream" });
    say({ reasoning: "Je regarde l’écran. ".repeat(20) });
    answer.on("close", () => { hungUp = !answer.writableEnded; });
    // Without any change, the chat asks once more: the second answer comes at once.
    finish = () => {
      answers = true;
      say({ content: JSON.stringify({ reply: "Rien à changer ici.", changes: [] }) }, "stop");
      answer.end("data: [DONE]\n\n");
    };
    if (answers) finish();
  });
  await new Promise<void>((ready) => { model.listen(0, "127.0.0.1", ready); });
  const api = await request.newContext({ baseURL: info.project.use.baseURL });
  shop = await makeShop(api);
  const saved = await api.put("/api/settings", { data: { kind: "local", api_base: `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`, model: "gemma4:26b", timeout: 60 } });
  expect(saved.ok()).toBe(true);
});

test.afterAll(async () => {
  await shop.api.delete("/api/settings");
  model.closeAllConnections();
  model.close();
});

const ask = async (page: Page) => {
  const field = page.getByLabel("Demander une modification à l’IA");
  await page.goto(`/#/projet/${shop.id}/prototype/ecrans/${shop.screens.Boutique}`);
  // A project just imported opens in the player the first time.
  await page.getByRole("button", { name: "Quitter" }).or(field).first().waitFor();
  if (await page.getByRole("button", { name: "Quitter" }).isVisible()) await page.getByRole("button", { name: "Quitter" }).click();
  await field.fill("Rends cet écran interactif");
  await page.getByRole("button", { name: "Envoyer" }).click();
  await expect(page.getByText(/gemma4:26b réfléchit · \d+ caractères/)).toBeVisible();
};

test("le chat dit ce que fait le modèle, puis montre sa réponse", async ({ page }) => {
  await ask(page);
  // Folded, the request stays visible at the bottom of the page.
  await page.getByRole("button", { name: "Replier les demandes" }).click();
  await expect(page.getByRole("group", { name: "Demande à l’IA en cours" })).toContainText("réfléchit");
  await page.getByRole("button", { name: "Demandes précédentes" }).click();
  await expect(page.getByRole("group", { name: "Demande à l’IA en cours" })).toHaveCount(0);
  finish();
  await expect(page.getByRole("button", { name: "Annuler" }).or(page.getByText(/aucun changement|Rien n’a changé/i)).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Arrêter" })).toHaveCount(0);
});

test("« Arrêter » raccroche au modèle et garde la demande", async ({ page }) => {
  hungUp = answers = false;
  await ask(page);
  await page.getByRole("button", { name: "Arrêter" }).click();
  await expect(page.getByRole("alert")).toContainText("Demande arrêtée");
  await expect(page.getByLabel("Demander une modification à l’IA")).toHaveValue("Rends cet écran interactif");
  await expect.poll(() => hungUp).toBe(true);
});
