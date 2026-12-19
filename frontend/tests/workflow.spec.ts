import { test, expect } from "@playwright/test";
test("plik SOR → weryfikacja → pismo → zatwierdzenie → DOCX", async ({
  page,
}) => {
  await page.route("https://tile.openstreetmap.org/**", (route) =>
    route.abort(),
  );
  const name = "E2E " + Date.now();
  await page.goto("/");
  await page
    .getByRole("button", { name: "Źródła i jakość", exact: true })
    .click();
  await page.getByLabel("Nazwa zbioru").fill(name);
  await page
    .getByLabel("Plik źródłowy")
    .setInputFiles("../data/synthetic/sor_demo.csv");
  await page.getByRole("button", { name: "Sprawdź plik" }).click();
  await expect(
    page.getByText("5 poprawnych wierszy · 0 błędnych · 4 przypadków"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Importuj i przetwórz" }).click();
  await expect(page.getByText(/Ekstrakcja zakończona/)).toBeVisible();
  await page.getByLabel("Rola demonstracyjna").selectOption("demo-officer");
  await expect(
    page.getByRole("heading", { name: "Przegląd", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Zbiór danych").selectOption({ label: name });
  await page.getByRole("button", { name: "Otwórz paszport" }).click();
  await page.getByRole("button", { name: "Utwórz projekt sprawy" }).click();
  await page.getByRole("button", { name: "Edytuj projekt" }).click();
  await page
    .getByRole("textbox", { name: "Adresat", exact: true })
    .fill("Demonstracyjna jednostka ds. BRD");
  await page.getByRole("button", { name: "Zapisz wersję" }).click();
  await page.getByRole("button", { name: "Przekaż do zatwierdzenia" }).click();
  await page.getByLabel("Potwierdzam treść i właściwość adresata.").check();
  await page.getByRole("button", { name: "Zatwierdź wersję" }).click();
  await expect(page.getByText("Zatwierdzony dokument")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Pobierz DOCX" }).click();
  expect((await download).suggestedFilename()).toMatch(/-v2.docx$/);
  await expect(page.getByText("Pobranie zatwierdzonego DOCX")).toBeVisible();
  const layers = ["cycling", "tram"].map((layer) =>
    page.waitForResponse(
      (r) => r.url().endsWith("/map/poznan/" + layer) && r.ok(),
    ),
  );
  await page.getByRole("button", { name: "Mapa", exact: true }).click();
  await expect(
    page.getByText(/Nie udało się pobrać części podkładu/),
  ).toBeVisible();
  for (const response of await Promise.all(layers)) {
    expect((await response.json()).features.length).toBeGreaterThan(0);
  }
  const tram = page.getByRole("button", { name: "Torowiska tramwajowe" });
  await expect(tram).toHaveAttribute("aria-pressed", "false");
  await tram.click();
  await expect(tram).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Trasy rowerowe" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByText("4 przypadków bez potwierdzonego miejsca zdarzenia."),
  ).toBeVisible();
});

test("portal demonstracyjny ukrywa małą grupę i przyjmuje zgłoszenie", async ({
  page,
  request,
}) => {
  const seed = await request.post("/api/v1/demo/import", {
    headers: { Authorization: "Bearer demo-analyst" },
  });
  expect(seed.ok()).toBeTruthy();
  await page.goto("/mieszkancy");
  await expect(page.getByText(/Liczebność ukryta/)).toBeVisible();
  await page
    .getByLabel("Opis", { exact: true })
    .fill("Syntetyczna przeszkoda na przejeździe");
  await page.getByLabel("Szerokość geograficzna").fill("52.40");
  await page.getByLabel("Długość geograficzna").fill("16.92");
  await page.getByRole("button", { name: "Zapisz zgłoszenie" }).click();
  await expect(page.getByRole("status")).toContainText("Przyjęte");
  await page.getByRole("button", { name: "Sprawdź status" }).click();
  await expect(page.getByRole("status")).toContainText("Przyjęte");
});

test("analityk widzi reguły i dowody po przetworzeniu pliku", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Źródła i jakość", exact: true })
    .click();
  await page.getByLabel("Nazwa zbioru").fill("Reguły " + Date.now());
  await page.getByLabel("Plik źródłowy").setInputFiles({
    name: "synthetic.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "id_przypadku,tresc_notatki\nSYN-1,Upadek z roweru.\nSYN-2,Brak danych.\n",
    ),
  });
  await page.getByRole("button", { name: "Sprawdź plik" }).click();
  await page.getByRole("button", { name: "Importuj i przetwórz" }).click();
  await expect(page.getByText(/Ekstrakcja zakończona/)).toBeVisible();
  await expect(page.getByText(/reguły: 1 \(50.0%\)/)).toBeVisible();
  await page.locator("summary").filter({ hasText: "do oceny" }).first().click();
  await expect(page.getByText(/Źródło wyniku: reguły/).first()).toBeVisible();
});
