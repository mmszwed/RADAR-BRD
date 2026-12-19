import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface BriefPayload {
  cityTotal: number | null;
  clustersTotal: number | null;
  sorCases: number | null;
  sorConfirmedInjuries: number | null;
  evaluatedCount: number;
  helpedCount: number;
  selectedChange: {
    street: string;
    title: string;
    verdict: string;
    before?: number;
    after?: number;
    effect_pct?: number;
    window_months?: number | null;
  } | null;
  scenarios: {
    title: string;
    streetLabel: string;
    effectPct: number | null;
    preventedPerYear: number | null;
    basis: string;
    source?: string;
  }[];
  baselineEvents: number;
}

function buildDeterministicBrief(p: BriefPayload): string[] {
  const bestScenario = [...p.scenarios]
    .filter((s) => s.effectPct != null)
    .sort((a, b) => (a.effectPct ?? 0) - (b.effectPct ?? 0))[0];

  const paragraphs: string[] = [
    `Zestawienie publicznych danych Smart City Poznań (${p.cityTotal != null ? p.cityTotal.toLocaleString("pl-PL") : "brak danych"} zgłoszeń, ${p.clustersTotal != null ? p.clustersTotal.toLocaleString("pl-PL") : "—"} skupisk) z zagregowanymi danymi urazowymi SOR (${p.sorCases ?? "—"} przypadków, w tym ${p.sorConfirmedInjuries ?? "—"} potwierdzonych urazów w aktywnym zbiorze demonstracyjnym) wskazuje na potrzebę przejścia od interwencji doraźnych do planowania inwestycji opartych na dowodach.`,
    p.selectedChange
      ? `Analiza historyczna metodą Hauera (równe okna przed/po z grupą porównawczą reszty miasta) dla przykładu „${p.selectedChange.street} — ${p.selectedChange.title}” wykazuje zmianę ${p.selectedChange.effect_pct != null ? `${p.selectedChange.effect_pct}%` : "nieustaloną"} (${p.selectedChange.before ?? "—"} przed vs ${p.selectedChange.after ?? "—"} po, werdykt: ${p.selectedChange.verdict}). W całym rejestrze syntetycznym pozytywny efekt potwierdzono dla ${p.helpedCount} z ${p.evaluatedCount} ocenionych inwestycji.`
      : `W rejestrze historycznym oceniono ${p.evaluatedCount} inwestycji z grupą porównawczą, z czego ${p.helpedCount} uzyskało statystycznie potwierdzoną redukcję zdarzeń.`,
    bestScenario
      ? `W symulacji scenariuszy (dla punktu bazowego ${p.baselineEvents} zdarzeń/rok) najsilniejszy ilustracyjny efekt redukcji wskazuje działanie „${bestScenario.title}” (${bestScenario.streetLabel}): ${bestScenario.effectPct}% (szacunkowo ok. ${bestScenario.preventedPerYear ?? "—"} unikniętych zdarzeń rocznie; baza: ${bestScenario.basis}${bestScenario.source ? `, źródło: ${bestScenario.source}` : ""}).`
      : "Wybierz scenariusze w zakładce Symulator, aby porównać potencjalną redukcję zdarzeń.",
    "Rekomendacja dla kadry zarządzającej: w pierwszej kolejności kierować budżet inwestycyjny w korytarze o jednoczesnym występowaniu powtarzalnych skupisk zgłoszeń i potwierdzonych urazów SOR, z wykluczeniem lokalizacji dublujących istniejącą infrastrukturę OSM. Wyniki symulatora mają charakter ilustracyjny (rejestr zmian jest syntetyczny) i wymagają audytu Miejskiego Inżyniera Ruchu.",
  ];
  return paragraphs;
}

export async function POST(req: NextRequest) {
  let payload: BriefPayload;
  try {
    payload = (await req.json()) as BriefPayload;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const apiKey = process.env.PCSS_API_KEY;
  const llmMode = process.env.LLM_MODE || "mock";
  const baseUrl =
    process.env.PCSS_API_URL || "https://llm.hpc.psnc.pl/v1/chat/completions";
  const model = process.env.PCSS_MODEL || "Bielik-11B-v3.0-Instruct";

  if (apiKey && llmMode === "pcss") {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 14000);
      const prompt = [
        "Jesteś analitykiem bezpieczeństwa ruchu drogowego Miasta Poznania.",
        "Napisz zwięzłe, formalne podsumowanie strategiczne (3-4 krótkie akapity po polsku) dla kadry zarządzającej miasta wyłącznie na podstawie poniższych danych JSON.",
        "ZASADY: nie wymyślaj żadnych liczb spoza JSON, wyraźnie zaznacz że rejestr inwestycji i dane SOR są syntetyczne (demo), a symulacje CMF są ilustracyjne (nie są zwalidowaną prognozą).",
        "DANE JSON:",
        JSON.stringify(payload),
      ].join("\n\n");

      const res = await fetch(baseUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 650,
          messages: [
            {
              role: "system",
              content:
                "Tworzysz rzeczowe raporty urzędowe po polsku bez zmyślania statystyk i bez formatowania markdown.",
            },
            { role: "user", content: prompt },
          ],
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.ok) {
        const data = (await res.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const raw = data.choices?.[0]?.message?.content?.trim();
        if (raw) {
          const paragraphs = raw
            .split(/\n{2,}/)
            .map((s) => s.replace(/^[-*#]+\s*/, "").trim())
            .filter(Boolean);
          if (paragraphs.length > 0) {
            return Response.json({
              engine: `${model} (PCSS)`,
              mode: "pcss",
              generated_at: new Date().toISOString(),
              paragraphs,
            });
          }
        }
      }
    } catch {
      // Fall through cleanly to deterministic synthesis
    }
  }

  return Response.json({
    engine: "Synteza deterministyczna · tryb demo (gotowe na Bielik-11B PCSS)",
    mode: "deterministic",
    generated_at: new Date().toISOString(),
    paragraphs: buildDeterministicBrief(payload),
  });
}
