import { Gauge } from "lucide-react";

export type Effectiveness = {
  total: number;
  routes: {
    rules: number;
    partial: number;
    pcss: number;
    manual: number;
    fixture: number;
    legacy: number;
  };
  pcss_avoided_pct: number | null;
  llm_fields: { field: string; count: number }[];
  tokens: {
    calls: number;
    prompt: number;
    completion: number;
    total: number;
    avg_per_call: number | null;
    avg_per_case: number | null;
  };
  latency_ms: { avg: number | null; p95: number | null };
  attempts: { avg: number | null; max: number | null };
  agreement: { field: string; compared: number; agreed: number }[];
  reasons: { reason: string; count: number }[];
};

const routeOrder = [
  "rules",
  "partial",
  "pcss",
  "manual",
  "fixture",
  "legacy",
] as const;

const routeLabels: Record<string, string> = {
  rules: "tylko reguły",
  partial: "reguły + Bielik (brakujące pola)",
  pcss: "pełny PCSS",
  manual: "reguły, braki do ręcznego uzupełnienia",
  fixture: "wzorzec demo",
  legacy: "starsze wyniki",
};

const fieldLabels: Record<string, string> = {
  vehicle: "pojazd",
  participant_role: "rola uczestnika",
  mechanism: "mechanizm",
  age_band: "wiek",
  reported_circumstances: "okoliczności",
  injury_findings: "urazy",
  outcome: "hospitalizacja/operacja",
  location: "miejsce zdarzenia",
  event_date: "data zdarzenia",
};

const reasonLabels: Record<string, string> = {
  missing_vehicle: "brak pojazdu",
  missing_participant_role: "brak roli uczestnika",
  missing_mechanism: "brak mechanizmu",
  missing_age_band: "brak wieku",
  missing_injury_findings: "urazy poza słownikiem",
  missing_outcome: "wynik leczenia poza słownikiem",
  missing_reported_circumstances: "okoliczność poza słownikiem",
  missing_location: "miejsce do ustalenia",
  uncovered_text: "treść medyczna poza słownikiem",
  conflict: "sprzeczne ustalenia",
  invalid_evidence: "brak zgodności cytatu",
  location_to_verify: "miejsce do weryfikacji",
  rule_llm_disagreement: "rozbieżność reguły–LLM",
};

const label = (map: Record<string, string>, key: string) => map[key] ?? key;

const fmt = (v: number | null | undefined, digits = 0) =>
  v == null || !Number.isFinite(v)
    ? "—"
    : v.toLocaleString("pl-PL", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });

const pct = (part: number, whole: number) =>
  whole > 0 ? `${fmt((100 * part) / whole, 1)}%` : "—";

export function ExtractionStats({ data }: { data: Effectiveness }) {
  const header = (
    <div className="sectionTitle">
      <Gauge />
      <h2>Skuteczność ekstrakcji</h2>
    </div>
  );
  const total = data?.total ?? 0;
  if (!data || total === 0)
    return (
      <section className="panel">
        {header}
        <p>Brak przetworzonych przypadków w tym zbiorze.</p>
      </section>
    );

  const agreement = data.agreement ?? [];
  const compared = agreement.reduce((s, a) => s + (a.compared ?? 0), 0);
  const agreed = agreement.reduce((s, a) => s + (a.agreed ?? 0), 0);
  const tokens = data.tokens;

  return (
    <section className="panel">
      {header}
      <dl>
        <dt>Bez pełnego PCSS</dt>
        <dd>
          {data.pcss_avoided_pct == null
            ? "—"
            : `${fmt(data.pcss_avoided_pct, 1)}%`}
        </dd>
        <dt>Tokeny na przypadek</dt>
        <dd>{fmt(tokens?.avg_per_case, 0)}</dd>
        <dt>Średni czas wywołania</dt>
        <dd>
          {data.latency_ms?.avg == null
            ? "—"
            : `${fmt(data.latency_ms.avg, 0)} ms`}
        </dd>
        <dt>Zgodność reguły–LLM</dt>
        <dd>{compared === 0 ? "—" : pct(agreed, compared)}</dd>
      </dl>

      <h3>Źródło wyniku</h3>
      <table>
        <thead>
          <tr>
            <th>Trasa</th>
            <th>Liczba</th>
            <th>Udział</th>
          </tr>
        </thead>
        <tbody>
          {routeOrder.map((key) => {
            const count = data.routes?.[key] ?? 0;
            return (
              <tr key={key}>
                <td>{routeLabels[key]}</td>
                <td>{fmt(count)}</td>
                <td>{pct(count, total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h3>Pola wysyłane do Bielika</h3>
      <table>
        <thead>
          <tr>
            <th>Pole</th>
            <th>Liczba</th>
          </tr>
        </thead>
        <tbody>
          {(data.llm_fields ?? []).map((f) => (
            <tr key={f.field}>
              <td>{label(fieldLabels, f.field)}</td>
              <td>{fmt(f.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Zgodność reguły–LLM</h3>
      <table>
        <thead>
          <tr>
            <th>Pole</th>
            <th>Porównane</th>
            <th>Zgodne</th>
            <th>Zgodność</th>
          </tr>
        </thead>
        <tbody>
          {agreement.map((a) => (
            <tr key={a.field}>
              <td>{label(fieldLabels, a.field)}</td>
              <td>{fmt(a.compared)}</td>
              <td>{fmt(a.agreed)}</td>
              <td>{pct(a.agreed, a.compared)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Powody kierowania do LLM/weryfikacji</h3>
      <table>
        <thead>
          <tr>
            <th>Powód</th>
            <th>Liczba</th>
          </tr>
        </thead>
        <tbody>
          {(data.reasons ?? []).map((r) => (
            <tr key={r.reason}>
              <td>{label(reasonLabels, r.reason)}</td>
              <td>{fmt(r.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p>
        Wywołania PCSS: {fmt(tokens?.calls)}, tokeny: {fmt(tokens?.total)}{" "}
        (wejście {fmt(tokens?.prompt)}, wyjście {fmt(tokens?.completion)}), p95
        czasu:{" "}
        {data.latency_ms?.p95 == null ? "—" : `${fmt(data.latency_ms.p95)} ms`},
        średnio prób: {fmt(data.attempts?.avg, 1)}
      </p>
    </section>
  );
}
