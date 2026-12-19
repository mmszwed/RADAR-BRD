"use client";
import { useEffect, useState } from "react";
import { Moderation } from "./Moderation";
import { Jobs } from "./Jobs";
import { FileUp, FlaskConical, ShieldCheck } from "lucide-react";
import { Api, Run, List, Review, Summary, Coverage } from "./api";
import { ExtractionStats, type Effectiveness } from "./ExtractionStats";

type Report = {
  headers: string[];
  missing: string[];
  unique_cases: number;
  rows_valid: number;
  rows_invalid: number;
  rows_total: number;
  errors: { row: number; code: string }[];
  preview?: { row: number; characters: number; contact_date: string | null }[];
};
export type ImportResult = Report & {
  job_id: string;
  dataset_id: string;
  import_id: string;
};
const columns = {
  source_type: "Typ źródła (opcjonalny)",
  modality: "Modalność badania (opcjonalna)",
  report_status: "Status opisu (opcjonalny)",
  case_key: "Identyfikator przypadku",
  text: "Treść notatki",
  contact_at: "Data kontaktu",
  note_at: "Data notatki",
};
const defaults: Record<string, string> = {
  source_type: "typ_zrodla",
  modality: "modalnosc",
  report_status: "status_opisu",
  case_key: "id_przypadku",
  text: "tresc_notatki",
  contact_at: "data_kontaktu",
  note_at: "data_notatki",
};
export function Sources({
  api,
  token,
  run,
  onImport,
  onDemo,
  ds,
  summary,
  real,
  analyst,
  updated,
}: {
  api: Api;
  token: string;
  run: Run;
  onImport: (r: ImportResult) => Promise<void>;
  onDemo: () => void;
  ds: string;
  summary: Summary | null;
  real: boolean;
  analyst: boolean;
  updated: () => void;
}) {
  const [file, setFile] = useState<File | null>(null),
    [name, setName] = useState(""),
    [mode, setMode] = useState("synthetic"),
    [cleared, setCleared] = useState(false);
  const [mapping, setMapping] = useState(defaults),
    [report, setReport] = useState<Report | null>(null),
    [checked, setChecked] = useState(false);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [effectiveness, setEffectiveness] = useState<Effectiveness | null>(
    null,
  );
  const [effErr, setEffErr] = useState(false);
  const [review, setReview] = useState<Review[]>([]),
    [seq, setSeq] = useState(0),
    [err, setErr] = useState("");
  useEffect(() => {
    let active = true;
    setReview([]);
    setCoverage(null);
    setEffectiveness(null);
    setEffErr(false);
    setErr("");
    if (ds && analyst)
      api<Effectiveness>("/review/effectiveness?dataset_id=" + ds)
        .then((e) => {
          if (active) setEffectiveness(e);
        })
        .catch(() => {
          if (active) setEffErr(true);
        });
    if (ds && analyst)
      Promise.all([
        api<List<Review>>("/review?dataset_id=" + ds),
        api<Coverage>("/review/coverage?dataset_id=" + ds),
      ])
        .then(([v, stats]) => {
          if (active) {
            setReview(v.items);
            setCoverage(stats);
          }
        })
        .catch((e) => active && setErr(e.message));
    return () => {
      active = false;
    };
  }, [
    ds,
    api,
    analyst,
    seq,
    summary?.dataset_quality.review_cases,
    summary?.dataset_quality.approved_cases,
  ]);
  const form = () => {
    const f = new FormData();
    if (file) f.append("file", file);
    f.append("mapping", JSON.stringify(mapping));
    f.append("dataset_name", name);
    f.append("mode", mode);
    f.append("cleared", String(cleared));
    return f;
  };
  return (
    <div className="stack">
      {analyst && (
        <section className="panel">
          <div className="sectionTitle">
            <FileUp />
            <h2>Import CSV</h2>
          </div>
          <div className="formgrid">
            <label>
              Nazwa zbioru
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="np. Próbka czerwcowa"
              />
            </label>
            <label>
              Plik źródłowy
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setReport(null);
                  setChecked(false);
                }}
              />
            </label>
            {real && (
              <label>
                Rodzaj zbioru
                <select value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="synthetic">Syntetyczny</option>
                  <option value="real">Rzeczywisty</option>
                </select>
              </label>
            )}
          </div>
          {mode === "real" && (
            <label className="check">
              <input
                type="checkbox"
                checked={cleared}
                onChange={(e) => setCleared(e.target.checked)}
              />
              Potwierdzam uprzednią anonimizację i dopuszczenie materiału do
              PCSS.
            </label>
          )}
          {report && (
            <>
              <h3>Mapowanie kolumn</h3>
              <div className="formgrid">
                {Object.entries(columns).map(([k, v]) => (
                  <label key={k}>
                    {v}
                    <select
                      value={mapping[k]}
                      onChange={(e) => {
                        setMapping({ ...mapping, [k]: e.target.value });
                        setChecked(false);
                      }}
                    >
                      <option value="">Pomiń</option>
                      {report.headers.map((h) => (
                        <option key={h}>{h}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <p>
                {report.rows_valid} poprawnych wierszy · {report.rows_invalid}{" "}
                błędnych · {report.unique_cases} przypadków
              </p>
              {!!report.missing.length && (
                <p role="alert">
                  Przypisz wymagane kolumny identyfikatora i treści.
                </p>
              )}
              {!!report.preview?.length && (
                <table>
                  <thead>
                    <tr>
                      <th>Wiersz</th>
                      <th>Data kontaktu</th>
                      <th>Długość notatki</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.preview.map((r) => (
                      <tr key={r.row}>
                        <td>{r.row}</td>
                        <td>{r.contact_date ?? "Nieustalona"}</td>
                        <td>{r.characters} znaków</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {report.errors.map((e) => (
                <p key={e.row}>Wiersz {e.row} · niepoprawne pola</p>
              ))}
            </>
          )}
          <div className="actions">
            <button
              disabled={!file}
              onClick={() =>
                run(async () => {
                  const r = await api<Report>(
                    "/imports/preview",
                    "POST",
                    form(),
                  );
                  setReport(r);
                  setChecked(r.rows_valid > 0);
                })
              }
            >
              Sprawdź plik
            </button>
            <button
              className="primary"
              disabled={
                !checked || !name.trim() || (mode === "real" && !cleared)
              }
              onClick={() =>
                run(async () => {
                  const r = await api<ImportResult>("/imports", "POST", form());
                  setReport(r);
                  await onImport(r);
                })
              }
            >
              Importuj i przetwórz
            </button>
            {!real && (
              <button onClick={onDemo}>
                <FlaskConical size={16} />
                Wczytaj próbkę SOR
              </button>
            )}
          </div>
        </section>
      )}
      {analyst && ds && (
        <Moderation api={api} token={token} ds={ds} run={run} />
      )}
      {analyst && ds && <Jobs api={api} ds={ds} run={run} />}
      {summary && (
        <section className="panel">
          <h2>Pokrycie danych</h2>
          <p>
            Pełny zbiór · zaimportowane przypadki:{" "}
            {summary.dataset_quality.imported_cases}, zatwierdzone:{" "}
            {summary.dataset_quality.approved_cases}, w weryfikacji:{" "}
            {summary.dataset_quality.review_cases}, odrzucone:{" "}
            {summary.dataset_quality.rejected_cases}.
          </p>
          <table>
            <thead>
              <tr>
                <th>Pole</th>
                <th>Nieustalone</th>
                <th>Przypadki w zakresie</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Lokalizacja", summary.unknown_location_count],
                ["Wiek", summary.unknown_age_count],
                ["Data zdarzenia", summary.unknown_event_date_count],
              ].map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{v}</td>
                  <td>{summary.case_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {analyst && ds && effectiveness && (
        <ExtractionStats data={effectiveness} />
      )}
      {analyst && ds && effErr && (
        <section className="panel">
          <p role="alert">Nie udało się pobrać statystyk ekstrakcji.</p>
        </section>
      )}
      {analyst && (
        <section className="panel">
          <div className="sectionTitle">
            <ShieldCheck />
            <h2>Kolejka weryfikacji</h2>
          </div>
          {coverage && coverage.total > 0 && (
            <p>
              Źródło wyniku w całym zbiorze · reguły: {coverage.rules} (
              {((100 * coverage.rules) / coverage.total).toFixed(1)}%), PCSS:{" "}
              {coverage.pcss}, do ręcznego uzupełnienia: {coverage.manual},
              wzorce demo: {coverage.fixture}, starsze wyniki bez oznaczenia:{" "}
              {coverage.legacy}.
            </p>
          )}
          {err && <p role="alert">{err}</p>}
          {review.length === 0 ? (
            <p>Brak rekordów oczekujących na weryfikację.</p>
          ) : (
            review.map((r) => (
              <ReviewItem
                key={r.id}
                r={r}
                api={api}
                run={run}
                done={() => {
                  setSeq(seq + 1);
                  updated();
                }}
              />
            ))
          )}
        </section>
      )}
    </div>
  );
}
function ReviewItem({
  r,
  api,
  run,
  done,
}: {
  r: Review;
  api: Api;
  run: Run;
  done: () => void;
}) {
  const [value, setValue] = useState(JSON.stringify(r.result, null, 2)),
    [reason, setReason] = useState("");
  const [point, setPoint] = useState(false),
    [lat, setLat] = useState(""),
    [lon, setLon] = useState(""),
    [district, setDistrict] = useState(""),
    [source, setSource] = useState("");
  return (
    <details>
      <summary>
        Przypadek {r.case_id.slice(0, 8)} · {r.errors.join(", ") || "do oceny"}
      </summary>
      {r.route && (
        <p>
          Źródło wyniku:{" "}
          {
            {
              rules: "reguły",
              partial: "reguły + Bielik (brakujące pola)",
              manual: "reguły do uzupełnienia",
              fixture: "wzorzec demo",
              pcss: "PCSS Bielik",
            }[r.route]
          }{" "}
          · {r.ruleset_version}
        </p>
      )}
      {r.llm_reasons?.length ? (
        <p>
          Powody weryfikacji:{" "}
          {r.llm_reasons
            .map(
              (k) =>
                (
                  ({
                    additional_content: "dodatkowa treść lub opis badania",
                    vehicle_review: "pojazd wymaga sprawdzenia",
                    mechanism_review: "mechanizm wymaga sprawdzenia",
                    conflict: "sprzeczne ustalenia",
                    invalid_evidence: "brak zgodności cytatu",
                    unmapped_circumstance: "okoliczność poza słownikiem",
                    missing_vehicle: "brak pojazdu",
                    missing_participant_role: "brak roli uczestnika",
                    missing_mechanism: "brak mechanizmu",
                    missing_age_band: "brak wieku",
                    missing_injury_findings: "urazy poza słownikiem",
                    missing_outcome: "wynik leczenia poza słownikiem",
                    missing_reported_circumstances:
                      "okoliczność poza słownikiem",
                    missing_location: "miejsce do ustalenia",
                    uncovered_text: "treść medyczna poza słownikiem",
                    location_to_verify: "miejsce do weryfikacji",
                    rule_llm_disagreement: "rozbieżność reguły–LLM",
                  }) as Record<string, string>
                )[k] ?? k.replaceAll("_", " "),
            )
            .join(", ")}
        </p>
      ) : null}
      {r.route === "pcss" && r.proposal && (
        <details>
          <summary>Porównaj z wynikiem reguł</summary>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {JSON.stringify(r.proposal, null, 2)}
          </pre>
        </details>
      )}
      {r.notes.map((n) => (
        <blockquote key={n.source_ref}>
          <small>{n.source_ref}</small>
          <p>{n.text}</p>
        </blockquote>
      ))}
      <label>
        Wynik ekstrakcji (JSON)
        <textarea
          rows={10}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <label>
        Uzasadnienie decyzji
        <input value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={point}
          onChange={(e) => setPoint(e.target.checked)}
        />
        Zweryfikowano współrzędne miejsca zdarzenia
      </label>
      {point && (
        <div className="formgrid">
          {[
            ["Szerokość", lat, setLat],
            ["Długość", lon, setLon],
            ["Dzielnica", district, setDistrict],
            ["Źródło współrzędnych", source, setSource],
          ].map(([k, v, set]) => (
            <label key={String(k)}>
              {String(k)}
              <input
                value={String(v)}
                onChange={(e) => (set as (v: string) => void)(e.target.value)}
              />
            </label>
          ))}
        </div>
      )}
      <div className="actions">
        {[
          ["approve", "Akceptuj wynik"],
          ["correct", "Zapisz korektę"],
          ["reject", "Odrzuć"],
        ].map(([d, title]) => (
          <button
            key={d}
            disabled={
              reason.trim().length < 3 || (point && (!lat || !lon || !source))
            }
            onClick={() =>
              run(async () => {
                await api("/review/" + r.id, "PATCH", {
                  decision: d,
                  reason,
                  expected_version: r.version,
                  result: d === "correct" ? JSON.parse(value) : undefined,
                  location: point
                    ? {
                        latitude: Number(lat),
                        longitude: Number(lon),
                        district,
                        source,
                      }
                    : undefined,
                });
                done();
              })
            }
          >
            {title}
          </button>
        ))}
      </div>
    </details>
  );
}
