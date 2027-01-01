import { PLACES, card, expect, shown, signIn, test } from "./protolab";

for (const [place, open] of PLACES) test(`sur un téléphone, ${place}, la maquette remplit l’écran et son menu reste en bas`, async ({ page, shop }) => {
  await open(page, shop);
  await expect(page.getByRole("button", { name: "Options de l’essai", exact: true })).toBeVisible();
  await signIn(page);
  const { width, height } = page.viewportSize()!;
  const screen = (await page.locator(".pl-root").boundingBox())!;
  expect(screen.width).toBeCloseTo(width, 0);
  expect(Math.abs(screen.height - height)).toBeLessThan(2);
  const menu = page.locator(".pl-bar").filter({ hasText: "Boutique" });
  await expect(menu).toHaveCount(1);
  const bar = (await menu.boundingBox())!;
  expect(Math.abs(bar.y + bar.height - height)).toBeLessThan(2);
  // Not the page, only the screen of the mockup scrolls.
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= document.documentElement.clientHeight)).toBe(true);
});

test("balayer un élément vers la gauche le retire du panier", async ({ page, shop }) => {
  await page.goto(shop.files.prototype);
  await signIn(page);
  await card(page, "Cactus").tap();
  await shown(page).getByRole("button", { name: "Ajouter au panier" }).tap();
  const item = shown(page).locator('[data-pl-id="4:5"]');
  await expect(item).toHaveCount(1);
  await expect(page.locator(".pl-leave")).toHaveCount(0);
  const box = (await item.boundingBox())!;
  const touch = await page.context().newCDPSession(page);
  const y = box.y + box.height / 2;
  const from = box.x + box.width - 60;
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
  for (let step = 1; step <= 10; step++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from - step * 22, y }] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(item).toHaveCount(0);
  await expect(shown(page).getByText("Aucun élément")).toBeVisible();
});
