/** Ce qu'un clic retient (une variable Figma) se voit, se change et suit dans l'écran d'après. */
import type { Page } from "@playwright/test";
import { expect, makeShop, shown, test } from "./protolab";

const text = (id: string, characters: string, variable?: string) => ({
  id, name: characters, type: "TEXT", characters, style: { fontSize: 14 }, absoluteBoundingBox: { x: 0, y: 0, width: 140, height: 20 }, fills: [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 } }],
  ...(variable ? { boundVariables: { characters: { type: "VARIABLE_ALIAS", id: variable } } } : {}),
});
const set = (variableId: string, value: string) => ({ type: "SET_VARIABLE", variableId, variableValue: { type: "STRING", resolvedType: "STRING", value } });
const slot = (id: string, day: string, hour: string) => ({
  id, name: "Créneau", type: "FRAME", layoutMode: "VERTICAL", absoluteBoundingBox: { x: 0, y: 0, width: 164, height: 44 }, paddingLeft: 12, paddingTop: 12, paddingRight: 12, paddingBottom: 12, children: [text(`${id}t`, hour)],
  interactions: [{ trigger: { type: "ON_CLICK" }, actions: [set("jour", day), set("heure", hour), { type: "NODE", destinationId: "20:1", navigation: "NAVIGATE" }] }],
});
const frame = (id: string, name: string, x: number, children: unknown[]) => ({
  id, name, type: "FRAME", layoutMode: "VERTICAL", itemSpacing: 24, paddingLeft: 24, paddingTop: 24, absoluteBoundingBox: { x, y: 0, width: 390, height: 844 }, children,
});
const variable = (id: string, value: string) => ({ id, name: `visite/${id}`, resolvedType: "STRING", variableCollectionId: "c", valuesByMode: { m: value } });
const visits = {
  name: "Visites", source: "proto-export",
  document: { id: "0:0", type: "DOCUMENT", children: [{ id: "0:1", type: "CANVAS", name: "P", children: [
    frame("10:1", "Horaires", 0, [text("10:9", "Choisissez"), slot("10:2", "Mardi", "09:00"), slot("10:3", "Jeudi", "10:00")]),
    frame("20:1", "Récapitulatif", 500, [text("20:9", "C’est noté"), text("20:2", "Lundi", "jour"), text("20:3", "14:30", "heure")]),
    frame("30:1", "Merci", 1000, [text("30:9", "À bientôt"), text("30:2", "Lundi", "jour")]),
  ] }] },
  variables: { meta: { variables: { jour: variable("jour", "Lundi"), heure: variable("heure", "14:30") }, variableCollections: { c: { id: "c", name: "C", defaultModeId: "m", modes: [{ modeId: "m", name: "M" }] } } } },
};

const panel = (page: Page) => page.getByRole("complementary", { name: "Réglages de l’élément" });

test("ce qu’un clic retient se voit, se change et suit, même vers un autre écran", async ({ page, shop }) => {
  const { id } = await (await shop.api.post("/api/projects", { data: { name: "Visites" } })).json() as { id: string };
  await shop.api.post(`/api/projects/${id}/figma`, { multipart: { files: { name: "visites.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(visits)) } } });
  const { screens } = await (await shop.api.get(`/api/projects/${id}/prototype`)).json() as { screens: { id: string; name: string }[] };
  const screen = (name: string) => screens.find((item) => item.name === name)!.id;
  await page.goto(`/#/projet/${id}/prototype/ecrans/${screen("Horaires")}`);

  await page.getByRole("main").locator(".pl-root").getByText("09:00").click();
  await expect(panel(page).getByText("Ce choix retient")).toBeVisible();
  await expect(panel(page).getByLabel("Heure")).toHaveValue("09:00");
  await panel(page).getByLabel("Jour").fill("Mercredi");
  await panel(page).getByLabel("Jour").press("Enter");
  await expect(page.getByRole("button", { name: "Annuler : Valeur retenue modifiée" })).toBeEnabled();

  // Told on the screen too, from one end to the other.
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Vers « Récapitulatif », avec Jour et Heure" }).click();
  await expect(main.getByText(/^Relier « 09:00 » à/)).toBeVisible();
  await page.getByRole("navigation", { name: "Écrans" }).getByRole("button", { name: "Récapitulatif", exact: true }).click();
  await main.locator(".pl-root").getByText("Lundi").click();
  await main.getByRole("button", { name: "Vient de « Horaires »" }).click();
  await expect(panel(page).getByLabel("Heure")).toHaveValue("09:00");

  // And for the whole screen, without choosing anything.
  const behavior = page.getByRole("complementary", { name: "Comportement" });
  await page.getByRole("button", { name: "Autres actions" }).click();
  await page.getByRole("button", { name: "Comportement" }).click();
  const passing = behavior.getByRole("region", { name: "Ce que les clics transmettent" });
  await expect(passing.getByText("Jour, Heure")).toBeVisible();
  await expect(passing.getByRole("button", { name: "10:00" })).toBeVisible();
  await passing.getByRole("button", { name: "Récapitulatif" }).click();
  await expect(behavior.getByRole("region", { name: "Textes remplis par un clic" }).getByText("Heure ·")).toBeVisible();
  await page.getByRole("button", { name: "Fermer", exact: true }).click();
  await page.goto(`/#/projet/${id}/prototype/ecrans/${screen("Horaires")}`);
  await main.locator(".pl-root").getByText("09:00").click();

  // From the choice to the text that shows it, and back.
  await panel(page).getByRole("button", { name: "Récapitulatif" }).click();
  await expect(panel(page).getByLabel("Ce que le texte affiche")).toHaveValue("");
  await expect(panel(page).getByText("Jour, retenu au clic")).toBeAttached();
  await expect(panel(page).getByText("Vient de Horaires (2 éléments)")).toBeVisible();
  await panel(page).getByRole("button", { name: "Horaires" }).click();
  await expect(panel(page).getByLabel("Jour")).toHaveValue("Mercredi");

  const play = async (hour: string) => {
    await page.goto(`/#/projet/${id}/essai`);
    await shown(page).getByText(hour).click();
  };
  await play("09:00");
  await expect(shown(page).getByText("C’est noté")).toBeVisible();
  await expect(shown(page).getByText("Mercredi")).toBeVisible();

  await shop.api.post(`/api/projects/${id}/screens/${screen("Horaires")}/links`, { data: { node: "10:3", target: screen("Merci") } });
  await page.reload();
  await page.getByRole("button", { name: "Réinitialiser" }).click();
  await shown(page).getByText("10:00").click();
  await expect(shown(page).getByText("À bientôt")).toBeVisible();
  await expect(shown(page).getByText("Jeudi")).toBeVisible();
});

test("les composants et le design system restent à portée dans un projet venu de Figma", async ({ page, shop }) => {
  await page.goto(`/#/projet/${shop.id}/prototype/ecrans/${shop.screens.Boutique}`);
  await page.getByRole("button", { name: "Autres actions" }).click();
  await expect(page.getByRole("button", { name: "Données", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Composants et design system" }).click();
  await page.getByRole("button", { name: "Design system", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Design system" })).toBeVisible();
  await expect(page.getByText("Vos maquettes gardent leur dessin.")).toBeVisible();
});

test("« Affiche » propose peu de données, et les autres se cherchent ; le sommaire mène à une liste", async ({ page, shop }) => {
  const mine = await makeShop(shop.api);
  for (const name of ["visites", "factures", "patients", "salles"]) {
    const rows = Array.from({ length: 12 }, (_, index) => ({ id: `${index}`, nom: `${name} ${index}`, lieu: "Lyon", jour: "Lundi", statut: "Ouvert" }));
    await shop.api.post(`/api/projects/${mine.id}/data`, { multipart: { files: { name: `${name}.json`, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(rows)) } } });
  }
  await page.goto(`/#/projet/${mine.id}/prototype/ecrans/${mine.screens.Boutique}`);
  await page.getByRole("main").locator(".pl-root").getByText("Nos plantes").click();
  await panel(page).getByText("Plus de réglages").click();
  const shows = panel(page).getByLabel("Ce que le texte affiche");
  expect(await shows.locator("option").count()).toBeLessThan(12);
  await shows.selectOption({ label: "Autres données…" });
  await panel(page).getByLabel("Chercher une donnée").fill("nombre factures");
  await panel(page).getByRole("button", { name: /^Nombre de « factures »/i }).click();
  await expect(shows.locator("option:checked")).toHaveText(/Nombre de « factures »/i);

  await page.getByRole("button", { name: "Autres actions" }).click();
  await page.getByRole("button", { name: "Données", exact: true }).click();
  const contents = page.getByRole("navigation", { name: "Sommaire des données" });
  await contents.getByRole("button", { name: /^salles/i }).click();
  await expect(page.getByLabel(/^Nom de l’objet salles/i)).toBeInViewport();
  await expect(contents.getByRole("button", { name: /^salles/i })).toBeInViewport();
});
