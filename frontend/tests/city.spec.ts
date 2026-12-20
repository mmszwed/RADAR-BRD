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
  await expect(page.getByText(/Spełnia warunki — problem sprawy:/).first()).toBeVisible();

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
  await expect(page.getByRole("region", { name: "Zakres danych" })).toContainText("syntetyczny rejestr inwestycji");
  await expect(page.getByRole("banner")).not.toContainText(/prototyp|demo/i);
  await page.getByRole("link", { name: "Panel BRD" }).click();
  await expect(page.getByText("Urzędniczka · demo", { exact: true })).toBeVisible();
});

test("mieszkaniec wysyła zdjęcie, analityk widzi je w moderacji", async ({
  page,
}) => {
  const description = `E2E: dziura na drodze rowerowej przy przejściu ${Date.now()}`;
  await page.goto("/mieszkancy");
  await page.getByPlaceholder(/Głęboka dziura/).fill(description);
  await page.getByLabel("Szerokość geograficzna").fill("52.4064");
  await page.getByLabel("Długość geograficzna").fill("16.9252");
  await page.locator('input[type="file"]').setInputFiles("tests/zdjecie.png");
  await expect(page.getByAltText("Podgląd zdjęcia")).toBeVisible();
  await page.getByRole("button", { name: "Zapisz zgłoszenie" }).click();
  await expect(page.getByAltText("Podgląd zdjęcia")).toBeHidden();

  const headers = { Authorization: "Bearer demo-analyst" };
  const datasets = await page.request.get("/api/v1/datasets?limit=200", { headers });
  expect(datasets.ok()).toBeTruthy();
  const dataset = (await datasets.json()).items.find((item: { name: string }) => item.name === "Próbka SOR · Poznań");
  expect(dataset).toBeTruthy();
  const reports = await page.request.get(`/api/v1/citizen/moderation?dataset_id=${dataset.id}&limit=200`, { headers });
  expect(reports.ok()).toBeTruthy();
  const report = (await reports.json()).items.find((item: { description: string }) => item.description === description);
  expect(report?.has_photo).toBe(true);
  const photo = await page.request.get(`/api/v1/citizen/moderation/${report.id}/photo`, { headers });
  expect(photo.ok()).toBeTruthy();
  expect(photo.headers()["content-type"]).toBe("image/jpeg");
});

test("przekazane pismo pozostaje w rejestrze, a urząd może zmienić stronę oczekującą", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Panel roboczy" });
  await expect(nav.getByRole("button")).toHaveText([
    /^Skrzynka/, "Pismo A4", /^Wysłane wnioski/, "Statystyki",
  ]);

  const row = page.getByRole("button", { name: /pojazd na chodniku lub drodze/i }).first();
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await row.click();
  const details = page.getByRole("region", { name: "Szczegóły sprawy" });
  await expect(details).toBeVisible();
  await row.click();
  await expect(details).toBeHidden();
  await row.click();
  await details.getByRole("button", { name: "Zatwierdź", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Potwierdź" }).click();
  await expect(row.getByText("Zatwierdzona", { exact: true })).toBeVisible();
  await details.getByRole("button", { name: /Pismo A4/ }).click();
  await expect(page.getByRole("button", { name: "Pobierz PDF" })).toBeEnabled();
  await page.getByRole("button", { name: "Odnotuj przekazanie" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Zapisz przekazanie" })).toBeDisabled();
  await dialog.getByLabel(/Sygnatura/).fill("DEMO-E2E");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Zapisz przekazanie" }).click();

  const entry = page.getByRole("button", { name: /Czekamy na adresata/ });
  await entry.click();
  await expect(page.getByText("DEMO-E2E")).toBeVisible();
  await expect(page.getByRole("heading", { name: "O co prosimy adresata" })).toBeVisible();
  await page.getByLabel("Stan korespondencji").selectOption("awaiting_us");
  await page.getByLabel("Ostatnia odpowiedź lub następny krok").fill("Adresat poprosił o uzupełnienie.");
  await page.getByRole("button", { name: "Zapisz status" }).click();
  await expect(page.getByRole("button", { name: /Adresat czeka na nas/ })).toBeVisible();
  await page.reload();
  await nav.getByRole("button", { name: /Wysłane wnioski/ }).click();
  await page.getByRole("button", { name: /Adresat czeka na nas/ }).click();
  await expect(page.getByLabel("Ostatnia odpowiedź lub następny krok")).toHaveValue("Adresat poprosił o uzupełnienie.");
  await page.getByRole("button", { name: "Otwórz pismo A4" }).click();
  await expect(page.getByText(/Przekazanie odnotowane/)).toBeVisible();
});

test("sprawa z listy nie dubluje propozycji w panelu mapy, a rejestr pokazuje przykłady demo", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Panel roboczy" });
  await page.getByRole("button", { name: /pojazd na chodniku lub drodze/i }).first().click();
  const inspector = page.getByRole("region", { name: "Szczegóły miejsca" });
  await expect(page.getByRole("region", { name: "Szczegóły sprawy" })).toBeVisible();
  await expect(inspector).toBeHidden();
  await page.getByRole("region", { name: "Szczegóły sprawy" }).getByRole("button", { name: /Pismo A4/ }).click();
  await expect(page.getByRole("button", { name: "Pobierz PDF" })).toBeEnabled();

  await nav.getByRole("button", { name: /Wysłane wnioski/ }).click();
  const examples = page.getByRole("region", { name: "Przykłady demonstracyjne" });
  await expect(examples.getByText("DANE FIKCYJNE")).toBeVisible();
  const sent = examples.getByRole("button", { name: /Wysłane · oczekuje na odpowiedź/ });
  await expect(sent).toHaveCount(2);
  await sent.first().click();
  await expect(examples.getByText(/ZDM ma potwierdzić/)).toBeVisible();
  const pending = examples.getByRole("button", { name: /Do wysłania · po naszej stronie/ });
  await expect(pending).toHaveCount(2);
  await pending.first().click();
  await expect(examples.getByText("Pismo czeka na przekazanie.")).toBeVisible();
  await expect(examples.getByText(/Sprawdzamy szkic z lokalizacją przejścia/)).toBeVisible();
  await expect(examples.getByText(/ZDM ma potwierdzić/)).toBeHidden();
  await expect(inspector).toBeHidden();
});

test("wniosek o chodnik pokazuje konkretną prośbę i kanał doręczeń", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Święty Marcin 33/ }).first().click();
  await page.getByRole("region", { name: "Szczegóły sprawy" }).getByRole("button", { name: /Pismo A4/ }).click();
  const letter = page.getByRole("article", { name: "Podgląd pisma" });
  await expect(letter.getByRole("heading", { name: /Wniosek o poprawę dostępności chodnika/ })).toBeVisible();
  const recipient = letter.getByRole("region", { name: "Adresat i kontakt" });
  await expect(recipient.getByText("AE:PL-46081-20925-AEABE-27")).toBeVisible();
  await expect(letter.getByText(/Przeprowadzić wizję lokalną przy Święty Marcin 33/)).toBeVisible();
  await expect(letter.getByRole("heading", { name: "Prosimy o odpowiedź" })).toBeVisible();
  for (const format of ["PDF", "DOCX"]) {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: `Pobierz ${format}` }).click();
    expect((await download).suggestedFilename()).toMatch(new RegExp(`\\.${format.toLowerCase()}$`));
  }
});


test("panel miejski zawsze pokazuje profil urzędniczki demo", async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("radar-role", "demo-analyst"));
  const session = page.waitForResponse((response) => response.url().endsWith("/api/v1/session"));
  await page.goto("/");
  await expect(page.getByText("Maria Kowalska", { exact: true })).toBeVisible();
  await expect(page.getByText("Urzędniczka · demo", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Rola demonstracyjna")).toHaveCount(0);
  expect(await (await session).json()).toMatchObject({ role: "officer", demo: true });
});
