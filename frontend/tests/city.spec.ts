import { test, expect } from "@playwright/test";

// New flow (T20–T23, T14): requires Smart City reports, map layers and the inbox to be loaded
// (python -m app.city_reports, python -m app.city_map, "Odśwież skrzynkę").
test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) =>
    route.abort(),
  );
});

test("przegląd → zgłoszenia → mapa z warstwami miasta", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Miasto w liczbach")).toBeVisible();
  await page.getByRole("button", { name: "Zgłoszenia", exact: true }).click();
  await expect(
    page.getByText("Filtr transportowy według kategorii"),
  ).toBeVisible();
  await expect(page.getByText("smartcity-1").first()).toBeVisible();
  await page.getByRole("button", { name: "Mapa", exact: true }).click();
  await expect(page.getByText(/Drogi i pasy rowerowe \(\d+/)).toBeVisible();
  await expect(
    page.getByText(/Skupiska zgłoszeń Smart City \(\d+/),
  ).toBeVisible();
});

test("skrzynka: paszport z horyzontami, PDF i zatwierdzenie zbiorcze", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Rola demonstracyjna").selectOption("demo-officer");
  await page.getByRole("button", { name: "Skrzynka", exact: true }).click();
  await page.getByRole("button", { name: /^Wnioski \(\d+\)/ }).click();
  await page
    .getByText(/Pojazd na chodniku lub drodze · /)
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Infrastrukturalne" }),
  ).toBeVisible();
  await expect(page.getByText("odrzucone").first()).toBeVisible();
  await page.getByRole("button", { name: /Podgląd pisma/ }).click();
  const pdf = page.waitForEvent("download");
  await page.getByRole("button", { name: /Pobierz PDF/ }).click();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);

  await page.getByRole("button", { name: /^Usterki \(\d+\)/ }).click();
  const boxes = page.getByRole("checkbox");
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: /Zatwierdź zaznaczone \(2\)/ })
    .click();
  await expect(page.getByText(/Zatwierdzono/).first()).toBeVisible();
});

test("mieszkaniec wysyła zdjęcie, analityk widzi je w moderacji", async ({
  page,
}) => {
  await page.goto("/mieszkancy");
  await page
    .getByLabel("Opis")
    .fill("E2E: dziura na drodze rowerowej przy przejściu");
  await page.getByLabel("Szerokość geograficzna").fill("52.4064");
  await page.getByLabel("Długość geograficzna").fill("16.9252");
  await page
    .getByLabel("Zdjęcie (opcjonalnie)")
    .setInputFiles("tests/zdjecie.png");
  await expect(page.getByAltText("Podgląd zdjęcia")).toBeVisible();
  await page.getByRole("button", { name: "Zapisz zgłoszenie" }).click();
  await expect(page.getByAltText("Podgląd zdjęcia")).toBeHidden();

  await page.goto("/");
  await page
    .getByRole("button", { name: "Źródła i jakość", exact: true })
    .click();
  await page
    .getByLabel("Zbiór danych")
    .selectOption({ label: "Próbka SOR · Poznań" });
  await page.getByRole("button", { name: "Pokaż zdjęcie" }).last().click();
  await expect(
    page.getByAltText("Zdjęcie dołączone przez mieszkańca").first(),
  ).toBeVisible();
});
