"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Check, Database, FlaskConical, Lock, XCircle } from "lucide-react";
import { Moderation } from "./Moderation";
import { Jobs } from "./Jobs";
import { Api, Dataset, Run, List, Review, Summary, label } from "./api";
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
  return text.split(regex).map((part, idx) =>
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
  sets,
  onDatasetChange,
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
  sets: Dataset[];
  onDatasetChange: (id: string) => void;
  summary: Summary | null;
  real: boolean;
  analyst: boolean;
  updated: () => void;
  onSwitchToAnalyst?: () => void;
}) {
  const toast = useToast();
  const [subTab, setSubTab] = useState<"ai" | "clinical" | "moderation">("ai");
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [checked, setChecked] = useState(false);

  const [effectiveness, setEffectiveness] = useState<Effectiveness | null>(null);
  const [review, setReview] = useState<Review[]>([]);
  const [seq, setSeq] = useState(0);

  useEffect(() => {
    let active = true;
    if (!ds) return;
    api<Effectiveness>("/review/effectiveness?dataset_id=" + ds)
      .then((e) => active && setEffectiveness(e))
      .catch(() => undefined);
    api<List<Review>>("/review?dataset_id=" + ds)
      .then((v) => active && setReview(v.items))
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
    f.append("mode", "synthetic");
    f.append("cleared", "false");
    return f;
  };

  return (
    <div className="stageEnter">
      <div className="stageHeader" style={{ marginBottom: 18, paddingBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <h1 className="stageHeadline" style={{ marginTop: 0 }}>
            Strefa SOR
          </h1>
          <span className="pill pillClinical">
            <Lock size={12} /> Strefa ograniczona (RODO)
          </span>
          <div className="contextSelectWrap">
            <Database size={13} color="var(--ink-muted)" />
            <select
              aria-label="Zbiór danych"
              value={ds}
              onChange={(e) => onDatasetChange(e.target.value)}
            >
              {sets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="segmented" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "ai"}
            className={subTab === "ai" ? "segActive" : ""}
            onClick={() => setSubTab("ai")}
          >
            Jakość AI
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "clinical"}
            className={subTab === "clinical" ? "segActive" : ""}
            onClick={() => setSubTab("clinical")}
          >
            Weryfikacja notatek ({review.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "moderation"}
            className={subTab === "moderation" ? "segActive" : ""}
            onClick={() => setSubTab("moderation")}
          >
            Zdjęcia i import
          </button>
        </div>
      </div>

      {!analyst && onSwitchToAnalyst && (
        <div
          className="cardClinical"
          style={{
            marginBottom: 16,
            padding: "10px 16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ fontSize: "0.84rem" }}>
            Edycja i zatwierdzanie notatek SOR wymaga roli Analityka.
          </span>
          <button
            type="button"
            className="btn btnSm"
            style={{ borderColor: "var(--clinical)", color: "var(--clinical)" }}
            onClick={onSwitchToAnalyst}
          >
            Przełącz na Analityka
          </button>
        </div>
      )}

      {subTab === "ai" &&
        (effectiveness ? (
          <ExtractionStats data={effectiveness} />
        ) : (
          <div className="card">Wczytywanie…</div>
        ))}

      {subTab === "clinical" && (
        <div style={{ display: "grid", gap: 14 }}>
          {review.length === 0 ? (
            <div className="card" style={{ padding: 40, textAlign: "center", color: "var(--ink-muted)" }}>
              Brak notatek oczekujących na weryfikację.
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
                  toast.success(decision === "approve" ? "Zatwierdzono wynik" : "Odrzucono wynik");
                  setSeq((s) => s + 1);
                  updated();
                }}
              />
            ))
          )}
        </div>
      )}

      {subTab === "moderation" && (
        <div style={{ display: "grid", gap: 16 }}>
          <Moderation api={api} token={token} ds={ds} run={run} />
          <div className="grid12">
            <section className="card col7">
              <h3 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: 12 }}>
                Import pliku CSV (SOR)
              </h3>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nazwa zbioru…"
                />
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    setReport(null);
                    setChecked(false);
                  }}
                />
              </div>
              {report && (
                <p style={{ fontSize: "0.82rem", marginTop: 10 }}>
                  {report.rows_valid} poprawnych · {report.rows_invalid} błędnych · {report.unique_cases} przypadków
                </p>
              )}
              <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btnSm"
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
                  className="btn btnSm btnPrimary"
                  disabled={!checked || !name.trim() || !analyst}
                  onClick={() =>
                    run(async () => {
                      const r = await api<ImportResult>("/imports", "POST", form());
                      setReport(r);
                      await onImport(r);
                    })
                  }
                >
                  Importuj
                </button>
                {!real && (
                  <button type="button" className="btn btnSm" onClick={onDemo}>
                    <FlaskConical size={14} /> Wczytaj próbkę SOR
                  </button>
                )}
              </div>
            </section>
            <div className="col5">{ds && <Jobs api={api} ds={ds} run={run} />}</div>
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
  const [reason, setReason] = useState("Zgodne z notatką SOR.");
  const res = r.result as Record<string, unknown>;
  const quotes = Array.isArray(res.evidence_quotes) ? (res.evidence_quotes as string[]) : [];
  const fieldSources = (res.field_sources ?? {}) as Record<string, string>;
  const injuries = Array.isArray(res.injury_findings)
    ? (res.injury_findings as { type: string; assertion: string }[])
    : [];

  return (
    <article className="card">
      <div className="grid12">
        <div className="col6">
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
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {[
              ["Pojazd", "vehicle"],
              ["Mechanizm", "mechanism"],
              ["Okoliczność", "reported_circumstances"],
              ["Wiek", "age_band"],
            ].map(([title, key]) => {
              const src = fieldSources[key] ?? "rules";
              return (
                <div key={key} className="cardFlat" style={{ padding: "9px 12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                    <span>{title}</span>
                    <span className="mono">{src === "rules" ? "reguła" : "Bielik"}</span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: "0.88rem", marginTop: 2 }}>
                    {label(String(res[key] ?? "unknown"))}
                  </div>
                </div>
              );
            })}
          </div>

          {injuries.length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {injuries.map((inj, i) => (
                <span
                  key={i}
                  className={`pill ${inj.assertion === "confirmed" ? "pillClinical" : "pillNeutral"}`}
                >
                  {label(inj.type)} · {label(inj.assertion)}
                </span>
              ))}
            </div>
          )}

          {analyst && (
            <div style={{ display: "flex", gap: 8, marginTop: "auto", paddingTop: 6 }}>
              <input
                type="text"
                style={{ flex: 1 }}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-label="Uzasadnienie"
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
                <Check size={14} /> Akceptuj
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
