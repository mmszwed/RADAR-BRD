"use client";
import { useEffect, useState, type ReactNode } from "react";
import {
  Camera,
  Check,
  Cpu,
  FileUp,
  FlaskConical,
  Lock,
  ShieldCheck,
  Stethoscope,
  XCircle,
} from "lucide-react";
import { Moderation } from "./Moderation";
import { Jobs } from "./Jobs";
import { Api, Run, List, Review, Summary, Coverage, label } from "./api";
import { ExtractionStats, type Effectiveness } from "./ExtractionStats";
import { useToast } from "./ui/ToastProvider";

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

const defaults: Record<string, string> = {
  source_type: "typ_zrodla",
  modality: "modalnosc",
  report_status: "status_opisu",
  case_key: "id_przypadku",
  text: "tresc_notatki",
  contact_at: "data_kontaktu",
  note_at: "data_notatki",
};

function highlightQuotes(text: string, quotes: string[]): ReactNode {
  if (!quotes.length) return text;
  const escaped = quotes
    .filter((q) => q && q.length >= 4)
    .map((q) => q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!escaped.length) return text;
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    escaped.some((e) => new RegExp(`^${e}$`, "i").test(part)) ? (
      <mark key={idx} className="hlQuote">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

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
  onSwitchToAnalyst,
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
  onSwitchToAnalyst?: () => void;
}) {
  const toast = useToast();
  const [subTab, setSubTab] = useState<"ai" | "clinical" | "moderation" | "import">("ai");
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [mode] = useState("synthetic");
  const [report, setReport] = useState<Report | null>(null);
  const [checked, setChecked] = useState(false);

  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [effectiveness, setEffectiveness] = useState<Effectiveness | null>(null);
  const [review, setReview] = useState<Review[]>([]);
  const [seq, setSeq] = useState(0);

  useEffect(() => {
    let active = true;
    if (!ds) return;
    api<Effectiveness>("/review/effectiveness?dataset_id=" + ds)
      .then((e) => active && setEffectiveness(e))
      .catch(() => undefined);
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
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [ds, api, seq, summary?.dataset_quality.review_cases]);

  const form = () => {
    const f = new FormData();
    if (file) f.append("file", file);
    f.append("mapping", JSON.stringify(defaults));
    f.append("dataset_name", name);
    f.append("mode", mode);
    f.append("cleared", "false");
    return f;
  };

  return (
    <div className="stageEnter">
      <div className="stageHeader">
        <div>
          <div className="eyebrow eyebrowClinical">
            <Lock size={12} /> ETAP 05 / 05 · STREFA OGRANICZONA (RESTRICTED · RODO)
          </div>
          <h1 className="stageHeadline">
            Strefa Kliniczna SOR, Jakość AI (Bielik) i Moderacja
          </h1>
          <p className="stageLead">
            Izolowana strefa analityka i lekarza. Teksty notatek medycznych, cytaty dowodowe oraz
            surowe zdjęcia pozostają w schemacie <span className="mono">restricted</span> — warstwa
            miejska widzi wyłącznie zanonimizowane agregaty.
          </p>
        </div>

        <div className="segmented" role="tablist" aria-label="Widoki strefy klinicznej">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "ai"}
            className={subTab === "ai" ? "segActive" : ""}
            onClick={() => setSubTab("ai")}
          >
            <Cpu size={14} /> Skuteczność AI
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "clinical"}
            className={subTab === "clinical" ? "segActive" : ""}
            onClick={() => setSubTab("clinical")}
          >
            <Stethoscope size={14} /> Notatka → Fakt ({review.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "moderation"}
            className={subTab === "moderation" ? "segActive" : ""}
            onClick={() => setSubTab("moderation")}
          >
            <Camera size={14} /> Moderacja zdjęć
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "import"}
            className={subTab === "import" ? "segActive" : ""}
            onClick={() => setSubTab("import")}
          >
            <FileUp size={14} /> Import CSV
          </button>
        </div>
      </div>

      {/* RODO Separation Strip */}
      <div
        className="cardClinical"
        style={{
          marginBottom: 18,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          padding: "14px 20px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <ShieldCheck size={18} color="var(--clinical)" />
          <div style={{ fontSize: "0.84rem" }}>
            <strong style={{ color: "var(--clinical)" }}>Granica RODO aktywna:</strong> rola SQL
            miasta nie ma uprawnień <span className="mono">SELECT</span> do tabeli notatek SOR.
            Każde pole ekstrakcji wymaga dosłownego cytatu.
          </div>
        </div>
        {!analyst && onSwitchToAnalyst && (
          <button
            type="button"
            className="btn btnSm"
            style={{ borderColor: "var(--clinical)", color: "var(--clinical)" }}
            onClick={onSwitchToAnalyst}
          >
            Przełącz na Analityk · demo
          </button>
        )}
      </div>

      {subTab === "ai" && (
        <div style={{ display: "grid", gap: 16 }}>
          {effectiveness ? (
            <ExtractionStats data={effectiveness} />
          ) : (
            <div className="card">Wczytywanie metryk ekstrakcji…</div>
          )}
        </div>
      )}

      {subTab === "clinical" && (
        <div style={{ display: "grid", gap: 16 }}>
          {coverage && (
            <div className="cardFlat" style={{ fontSize: "0.83rem", color: "var(--ink-secondary)" }}>
              Pokrycie regułami w zbiorze:{" "}
              <strong className="mono">
                {coverage.rules} / {coverage.total} (
                {((100 * coverage.rules) / Math.max(1, coverage.total)).toFixed(1)}%)
              </strong>{" "}
              bez wywołania LLM · {coverage.pcss} z częściowym udziałem Bielika.
            </div>
          )}
          {review.length === 0 ? (
            <div className="card" style={{ padding: 40, textAlign: "center", color: "var(--ink-muted)" }}>
              Wszystkie notatki w tym zbiorze zostały zweryfikowane przez analityka.
            </div>
          ) : (
            review.map((r) => (
              <ClinicalReviewCard
                key={r.id}
                r={r}
                api={api}
                run={run}
                analyst={analyst}
                done={(decision) => {
                  toast.success(
                    decision === "approve" ? "Zatwierdzono fakt kliniczny" : "Odrzucono wynik ekstrakcji",
                    `Przypadek ${r.case_id.slice(0, 8)} został zaktualizowany w strefie restricted.`,
                  );
                  setSeq((s) => s + 1);
                  updated();
                }}
              />
            ))
          )}
        </div>
      )}

      {subTab === "moderation" && (
        <Moderation api={api} token={token} ds={ds} run={run} />
      )}

      {subTab === "import" && (
        <div className="grid12">
          <section className="card col7">
            <div className="eyebrow">IMPORT DANYCH SOR (CSV · UTF-8 / WINDOWS-1250)</div>
            <h2 style={{ fontSize: "1.1rem", fontWeight: 700, marginTop: 4, marginBottom: 14 }}>
              Wczytaj syntetyczny plik CSV lub próbkę demonstracyjną
            </h2>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <label style={{ display: "grid", gap: 6, fontSize: "0.84rem", fontWeight: 600 }}>
                Nazwa zbioru
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="np. Próbka SOR czerwiec"
                />
              </label>
              <label style={{ display: "grid", gap: 6, fontSize: "0.84rem", fontWeight: 600 }}>
                Plik źródłowy (.csv)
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
            </div>
            {report && (
              <div className="cardFlat" style={{ marginTop: 14, fontSize: "0.84rem" }}>
                <strong>
                  {report.rows_valid} poprawnych wierszy · {report.rows_invalid} błędnych ·{" "}
                  {report.unique_cases} przypadków
                </strong>
              </div>
            )}
            <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn"
                disabled={!file || !analyst}
                onClick={() =>
                  run(async () => {
                    const r = await api<Report>("/imports/preview", "POST", form());
                    setReport(r);
                    setChecked(r.rows_valid > 0);
                  })
                }
              >
                Sprawdź plik
              </button>
              <button
                type="button"
                className="btn btnPrimary"
                disabled={!checked || !name.trim() || !analyst}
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
                <button type="button" className="btn" onClick={onDemo}>
                  <FlaskConical size={15} /> Wczytaj próbkę SOR
                </button>
              )}
            </div>
          </section>

          <div className="col5">
            {ds && <Jobs api={api} ds={ds} run={run} />}
          </div>
        </div>
      )}
    </div>
  );
}

function ClinicalReviewCard({
  r,
  api,
  run,
  analyst,
  done,
}: {
  r: Review;
  api: Api;
  run: Run;
  analyst: boolean;
  done: (decision: string) => void;
}) {
  const [reason, setReason] = useState("Zgodne z notatką kliniczną SOR.");
  const res = r.result as Record<string, unknown>;
  const quotes = Array.isArray(res.evidence_quotes)
    ? (res.evidence_quotes as string[])
    : [];
  const fieldSources = (res.field_sources ?? {}) as Record<string, string>;
  const injuries = Array.isArray(res.injury_findings)
    ? (res.injury_findings as { type: string; assertion: string; quote?: string }[])
    : [];

  return (
    <article className="card">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          marginBottom: 14,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="pill pillClinical mono">PRZYPADEK {r.case_id.slice(0, 8)}</span>
          <span className="pill pillNeutral mono">
            {r.route === "rules"
              ? "Tylko reguły (0 tokenów)"
              : "Reguły + Bielik PCSS (tylko luki)"}
          </span>
        </div>
        <span className="mono" style={{ fontSize: "0.74rem", color: "var(--ink-muted)" }}>
          {r.ruleset_version}
        </span>
      </div>

      {/* SPLIT VIEW: Left Note with Highlighted Quotes | Right Extracted Structured Facts */}
      <div className="grid12">
        <div className="col6" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="eyebrow eyebrowClinical">
            NOTATKA KLINICZNA · PODŚWIETLONE CYTATY DOWODOWE
          </div>
          {r.notes.map((n) => (
            <div key={n.source_ref} className="clinicalQuoteBox">
              <div className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-muted)", marginBottom: 6 }}>
                {n.source_ref}
              </div>
              <div>{highlightQuotes(n.text, quotes)}</div>
            </div>
          ))}
        </div>

        <div className="col6" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="eyebrow">WYCIĄGNIĘTE FAKTY I POCHODZENIE POLA</div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 8,
            }}
          >
            {[
              ["Pojazd", "vehicle"],
              ["Mechanizm", "mechanism"],
              ["Okoliczność", "reported_circumstances"],
              ["Grupa wiekowa", "age_band"],
            ].map(([title, key]) => {
              const src = fieldSources[key] ?? "rules";
              return (
                <div key={key} className="cardFlat" style={{ padding: "10px 12px" }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <span className="eyebrow">{title}</span>
                    <span
                      className={`pill mono ${src === "rules" ? "pillEmerald" : "pillClinical"}`}
                      style={{ padding: "1px 6px", fontSize: "0.64rem" }}
                    >
                      {src === "rules" ? "REGUŁA" : "BIELIK"}
                    </span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: "0.9rem", marginTop: 4 }}>
                    {label(String(res[key] ?? "unknown"))}
                  </div>
                </div>
              );
            })}
          </div>

          {injuries.length > 0 && (
            <div className="cardFlat" style={{ padding: "10px 12px" }}>
              <div className="eyebrow" style={{ marginBottom: 6 }}>
                ROZPOZNANIA URAZOWE (Z NEGACJAMI)
              </div>
              <div style={{ display: "grid", gap: 6 }}>
                {injuries.map((inj, i) => (
                  <div
                    key={i}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      fontSize: "0.82rem",
                    }}
                  >
                    <span>
                      <strong>{label(inj.type)}</strong>
                      {inj.quote && (
                        <span style={{ color: "var(--ink-muted)" }}> — „{inj.quote}”</span>
                      )}
                    </span>
                    <span
                      className={`pill ${
                        inj.assertion === "confirmed"
                          ? "pillClinical"
                          : inj.assertion === "excluded"
                            ? "pillNeutral"
                            : "pillAmber"
                      }`}
                    >
                      {label(inj.assertion)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {analyst && (
            <div
              style={{
                display: "flex",
                gap: 8,
                alignItems: "center",
                marginTop: 6,
                flexWrap: "wrap",
              }}
            >
              <input
                type="text"
                style={{ flex: 1, minWidth: 180 }}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-label="Uzasadnienie decyzji"
                placeholder="Uzasadnienie weryfikacji…"
              />
              <button
                type="button"
                className="btn btnSm btnEmerald"
                disabled={reason.trim().length < 3}
                onClick={() =>
                  run(async () => {
                    await api("/review/" + r.id, "PATCH", {
                      decision: "approve",
                      reason,
                      expected_version: r.version,
                    });
                    done("approve");
                  })
                }
              >
                <Check size={14} /> Akceptuj wynik
              </button>
              <button
                type="button"
                className="btn btnSm btnDanger"
                disabled={reason.trim().length < 3}
                onClick={() =>
                  run(async () => {
                    await api("/review/" + r.id, "PATCH", {
                      decision: "reject",
                      reason,
                      expected_version: r.version,
                    });
                    done("reject");
                  })
                }
              >
                <XCircle size={14} /> Odrzuć
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
