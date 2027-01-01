/** Ce que partagent les parcours : un projet importé par l'API, et ses fichiers HTML exportés. */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, request, test as base, type APIRequestContext, type APIResponse, type Page } from "@playwright/test";
import type { ParticipantTask } from "../../src/player/ParticipantTest";
import type { Model } from "../../src/player/types";
import { example } from "../../src/lib/example";

export interface Shop {
  id: string;
  api: APIRequestContext;
  /** The id of a screen, by its name. */
  screens: Record<string, string>;
  /** The addresses of the files, opened without ProtoLab. */
  files: { prototype: string; test: string; review: string };
}

async function done(answer: Promise<APIResponse>): Promise<APIResponse> {
  const response = await answer;
  expect(response.ok(), `${response.url()} : ${response.status()}`).toBe(true);
  return response;
}
const json = async <T,>(answer: Promise<APIResponse>): Promise<T> => (await done(answer)).json() as Promise<T>;

export async function makeShop(api: APIRequestContext): Promise<Shop> {
  const { id } = await json<{ id: string }>(api.post("/api/projects", { data: { name: "Pépinière" } }));
  const root = `/api/projects/${id}`;
  await done(api.post(`${root}/figma`, { multipart: { files: { name: "pepiniere.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(example)) } } }));
  await done(api.put(`${root}/settings`, { data: { loading_ms: 200 } }));
  const model = await json<Model>(api.get(`${root}/prototype`));
  const screens = Object.fromEntries(model.screens.map((screen) => [screen.name, screen.id]));
  const set = async (screen: string, data: unknown) => { await done(api.post(`${root}/screens/${screens[screen]}/behaviors`, { data })); };
  await set("Panier", { kind: "rules", key: "4:8", value: { lines: ["Si nombre de Panier > 1, alors afficher « Une plante par commande »"] } });
  await set("Panier", { kind: "gestures", key: "4:5", value: { left: { type: "delete" } } });

  const version = await json<{ id: string }>(api.post(`${root}/versions`, { data: { label: "Essai" } }));
  const asked = await json<{ id: string; tasks: ParticipantTask[] }>(api.post(`${root}/tests`, { data: { name: "Acheter", version_id: version.id } }));
  await done(api.patch(`${root}/tests/${asked.id}`, { data: { tasks: [{ ...asked.tasks[0], instruction: "Achetez un cactus.", start: screens.Boutique, goals: [screens["Commande confirmée"]] }] } }));

  const folder = mkdtempSync(join(tmpdir(), "protolab-exports-"));
  const file = async (name: string, path: string) => {
    const place = join(folder, name);
    writeFileSync(place, await (await done(api.get(`${root}/${path}`))).body());
    return pathToFileURL(place).href;
  };
  return { id, api, screens, files: { prototype: await file("prototype.html", "export"), test: await file("test.html", `tests/${asked.id}/export`), review: await file("avis.html", "export-review") } };
}

/** `shop`: one project for each worker. `quiet`: the page must neither fail nor, in a file, ask for anything outside. */
export const test = base.extend<{ quiet: void }, { shop: Shop }>({
  shop: [async ({}, use, info) => {
    const api = await request.newContext({ baseURL: info.project.use.baseURL });
    await use(await makeShop(api));
    await api.dispose();
  }, { scope: "worker" }],
  quiet: [async ({ page }, use) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
    page.on("request", (asked) => { if (page.url().startsWith("file:") && /^(https?|wss?):/.test(asked.url())) problems.push(`demande réseau : ${asked.url()}`); });
    await use();
    expect(problems).toEqual([]);
  }, { auto: true }],
});

/** The two places where the same player runs. */
export const PLACES: [string, (page: Page, shop: Shop) => Promise<unknown>][] = [
  ["dans ProtoLab", (page, shop) => page.goto(`/#/projet/${shop.id}/essai`)],
  ["dans le fichier exporté", (page, shop) => page.goto(shop.files.prototype)],
];

/** The screen shown, once the one that leaves is gone. */
export const shown = (page: Page) => page.locator(".pl-root > .pl-anim");

export async function signIn(page: Page): Promise<void> {
  await shown(page).getByLabel("E-mail").fill("lea@exemple.fr");
  await shown(page).getByLabel("Mot de passe *").fill("secret-123");
  await shown(page).getByRole("button", { name: "Se connecter" }).click();
  await expect(shown(page).getByText("Nos plantes")).toBeVisible();
}

export const card = (page: Page, name: string) => shown(page).getByRole("button", { name: new RegExp(name) });

export { expect };
