import { test, expect, type Page } from "@playwright/test";

// Smart City Poznań UI: requires Smart City reports, map layers and the inbox to be loaded
// (python -m app.city_reports, python -m app.city_map, POST /inbox/rebuild) — scripts/test-stack.sh does it.
test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) =>
    route.abort(),
  );
});

const tab = (page: Page, name: RegExp | string) =>
  page.getByRole("button", { name, exact: typeof name === "string" });

test("mapa: skupiska zgłoszeń i oś czasu", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/\d+ skupisk/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Mapa ciepła" })).toBeVisible();
  await expect(page.getByLabel("Data od")).toBeVisible();
  await expect(page.getByLabel("Data do")).toBeVisible();
});

test("skrzynka: paszport z rankingiem propozycji, pismo PDF i zatwierdzenie zbiorcze", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, /^Wnioski \(\d+\)/).click();
  await page
    .getByText(/pojazd na chodniku lub drodze · /)
    .first()
    .click();
  // new infrastructure comes from the cause-based ranking, never from "no object on the map"
  await expect(page.getByText("INFRASTR.").first()).toBeVisible();
  await expect(page.getByText(/Przyczyna: pasujące/).first()).toBeVisible();

  await page.getByRole("button", { name: /Pismo A4 →/ }).click();
  const pdf = page.waitForEvent("download");
  await page.getByRole("button", { name: /Pobierz PDF/ }).click();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);

  await tab(page, /^Skrzynka \(\d+\)/).click();
  await tab(page, /^Usterki \(\d+\)/).click();
  const boxes = page.getByRole("checkbox");
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await tab(page, /^Zatwierdź \(2\)/).click();
  await expect(page.getByText(/Zatwierdzono zbiorczo 2 usterek/)).toBeVisible();
});

test("RADAR Impact: ocena inwestycji z /effects i jawne oznaczenie danych syntetycznych", async ({
  page,
}) => {
  await page.goto("/impact");
  await expect(page.getByText("Ocenione inwestycje (Hauer)")).toBeVisible();
  await page.getByRole("button", { name: /Historia inwestycji/ }).click();
  await expect(page.getByLabel("Wybierz inwestycję")).toBeVisible();
  await expect(
    page.getByLabel("Wybierz inwestycję").locator("option").first(),
  ).toHaveText(/\S/);
  await expect(page.getByText("syntetyczne (demo)").first()).toBeVisible();
});

test("mieszkaniec wysyła zdjęcie, analityk widzi je w moderacji", async ({
  page,
}) => {
  await page.goto("/mieszkancy");
  await page
    .getByPlaceholder(/Głęboka dziura/)
    .fill("E2E: dziura na drodze rowerowej przy przejściu");
  await page.getByLabel("Szerokość geograficzna").fill("52.4064");
  await page.getByLabel("Długość geograficzna").fill("16.9252");
  await page.locator('input[type="file"]').setInputFiles("tests/zdjecie.png");
  await expect(page.getByAltText("Podgląd zdjęcia")).toBeVisible();
  await page.getByRole("button", { name: "Zapisz zgłoszenie" }).click();
  await expect(page.getByAltText("Podgląd zdjęcia")).toBeHidden();

  await page.goto("/");
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="demo-analyst"]') })
    .selectOption("demo-analyst");
  await tab(page, "Strefa SOR").click();
  await page
    .getByLabel("Zbiór danych")
    .selectOption({ label: "Próbka SOR · Poznań" });
  await tab(page, "Zdjęcia").click();
  await page.getByRole("button", { name: "Pokaż zdjęcie" }).last().click();
  await expect(
    page.getByAltText("Zdjęcie dołączone przez mieszkańca").first(),
  ).toBeVisible();
});
