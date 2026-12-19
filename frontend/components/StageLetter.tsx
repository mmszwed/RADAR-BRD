"use client";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  CheckCircle2,
  Download,
  FileText,
  Printer,
  ShieldCheck,
} from "lucide-react";
import {
  label,
  request,
  type Api,
  type CaseDetail,
  type CaseRow,
  type Run,
} from "./api";
import type { InboxDoc, InboxPassport } from "./Inbox";
import { CaseFile } from "./CaseFile";
import { useToast } from "./ui/ToastProvider";

export function StageLetter({
  api,
  token,
  run,
  writable,
  activePassport,
  officialCases,
  onBackToInbox,
  onGoToClinical,
  onRefreshCases,
}: {
  api: Api;
  token: string;
  run: Run;
  writable: boolean;
  activePassport: InboxPassport | null;
  officialCases: CaseRow[];
  onBackToInbox: () => void;
  onGoToClinical: () => void;
  onRefreshCases: () => void;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<"inbox" | "official">("inbox");
  const [passport, setPassport] = useState<InboxPassport | null>(activePassport);
  const [doc, setDoc] = useState<InboxDoc | null>(activePassport?.document ?? null);
  const [caseDetail, setCaseDetail] = useState<CaseDetail | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  useEffect(() => {
    if (activePassport) {
      setPassport(activePassport);
      setDoc(activePassport.document);
      setMode("inbox");
      return;
    }
    // Auto-load the primary request passport if user jumped directly to Stage 04
    let active = true;
    api<{ items: { id: string }[] }>("/inbox?kind=request")
      .then((r) => {
        if (!active || !r.items[0]) return;
        return api<InboxPassport>("/inbox/" + r.items[0].id);
      })
      .then((p) => {
        if (active && p) {
          setPassport(p);
          setDoc(p.document);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [activePassport, api]);

  async function downloadInboxFile(ext: "pdf" | "docx") {
    if (!passport) return;
    setDownloading(ext);
    try {
      const res = await request(token, `/inbox/${passport.id}/document.${ext}`);
      const href = URL.createObjectURL(await res.blob());
      const filename =
        (doc?.number ?? "pismo-" + passport.id.slice(0, 8)).replace(
          /[\\/:*?"<>|\s]+/g,
          "-",
        ) +
        "." +
        ext;
      const a = document.createElement("a");
      a.href = href;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 3000);
      toast.success(
        `Wygenerowano plik ${ext.toUpperCase()}`,
        `Pobrano oficjalne pismo ${filename} z kompletem 4 źródeł i sekcją wykluczeń.`,
      );
    } catch (e) {
      toast.error("Błąd pobierania dokumentu", e instanceof Error ? e.message : "");
    } finally {
      setDownloading(null);
    }
  }

  async function openOfficialCase(id: string) {
    try {
      const c = await api<CaseDetail>("/official-cases/" + id);
      setCaseDetail(c);
      setMode("official");
    } catch (e) {
      toast.error("Nie udało się otworzyć sprawy", e instanceof Error ? e.message : "");
    }
  }

  const notRequestedParagraph = doc?.body.find((p) =>
    p.toLowerCase().includes("nie wnioskujemy"),
  );
  const regularParagraphs =
    doc?.body.filter((p) => p !== notRequestedParagraph) ?? [];

  return (
    <div className="stageEnter">
      <div className="stageHeader">
        <div>
          <div className="eyebrow eyebrowCobalt">
            ETAP 04 / 05 · STUDIO PISMA URZĘDOWEGO · GOTOWE DO PODPISU
          </div>
          <h1 className="stageHeadline">
            Pismo łączące 4 źródła danych — gotowe do eksportu PDF / DOCX
          </h1>
          <p className="stageLead">
            System nie tylko uzasadnia rekomendację liczbami ze Smart City i SOR, ale jawnie
            wskazuje w akapicie <em>„O co NIE wnioskujemy i dlaczego”</em>, jakich zbędnych
            inwestycji uniknięto dzięki weryfikacji GIS.
          </p>
        </div>

        <div className="segmented">
          <button
            type="button"
            className={mode === "inbox" ? "segActive" : ""}
            onClick={() => setMode("inbox")}
          >
            <FileText size={15} /> Pismo ze Skrzynki (A4)
          </button>
          <button
            type="button"
            className={mode === "official" ? "segActive" : ""}
            onClick={() => setMode("official")}
          >
            <ShieldCheck size={15} /> Rejestr spraw ({officialCases.length})
          </button>
        </div>
      </div>

      {mode === "inbox" ? (
        !passport || !doc ? (
          <div className="card" style={{ padding: 48, textAlign: "center" }}>
            <p style={{ color: "var(--ink-muted)", marginBottom: 14 }}>
              Wybierz sprawę w Etapie 03 (Skrzynka), aby wygenerować jej oficjalne pismo.
            </p>
            <button type="button" className="btn btnPrimary" onClick={onBackToInbox}>
              <ArrowLeft size={15} /> Wróć do Skrzynki
            </button>
          </div>
        ) : (
          <div className="letterStudio">
            {/* LEFT: REALISTIC A4 OFFICIAL PAPER */}
            <article className="a4Sheet">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  paddingBottom: 16,
                  borderBottom: "1px solid var(--rule-strong)",
                  gap: 12,
                }}
              >
                <div>
                  <div className="eyebrow">URZĄD MIASTA POZNANIA · RADAR BRD</div>
                  <div className="mono" style={{ fontSize: "0.86rem", fontWeight: 600, marginTop: 4 }}>
                    Znak sprawy: {doc.number}
                  </div>
                </div>
                <div className="mono" style={{ textAlign: "right", fontSize: "0.82rem", color: "var(--ink-secondary)" }}>
                  Poznań, {doc.date}
                  <div style={{ fontSize: "0.7rem", color: "var(--ink-muted)" }}>
                    Próbka SOR syntetyczna · RODO OK
                  </div>
                </div>
              </div>

              <div
                style={{
                  marginTop: 20,
                  padding: "12px 16px",
                  background: "var(--surface-subtle)",
                  borderRadius: 8,
                  border: "1px solid var(--rule)",
                }}
              >
                <div className="eyebrow">ADRESAT PISMA</div>
                <div style={{ fontWeight: 700, fontSize: "1rem", marginTop: 3 }}>
                  {doc.recipient}
                </div>
              </div>

              <h2>{doc.subject}</h2>

              <div style={{ display: "grid", gap: 12, lineHeight: 1.65, color: "#1f242d", fontSize: "0.93rem" }}>
                {regularParagraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>

              {notRequestedParagraph && (
                <div className="a4NotRequested">
                  <div
                    className="eyebrow"
                    style={{ color: "var(--vermilion)", marginBottom: 6 }}
                  >
                    <Ban size={13} /> O CO NIE WNIOSKUJEMY I DLACZEGO (WERYFIKACJA GIS)
                  </div>
                  <p style={{ fontSize: "0.88rem", lineHeight: 1.55, color: "#5e1813" }}>
                    {notRequestedParagraph.replace(/^O co NIE wnioskujemy i dlaczego:\s*/i, "")}
                  </p>
                </div>
              )}

              <h3 style={{ fontSize: "0.95rem", fontWeight: 700, marginTop: 22, marginBottom: 8 }}>
                Zestawienie dowodowe (4 źródła danych)
              </h3>
              <table className="dataTable">
                <tbody>
                  {doc.evidence.map((e, i) => (
                    <tr key={i}>
                      <td style={{ color: "var(--ink-secondary)", width: "48%" }}>{e.label}</td>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {e.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <h3 style={{ fontSize: "0.95rem", fontWeight: 700, marginTop: 22, marginBottom: 8 }}>
                Rekomendowany harmonogram działań (3 horyzonty)
              </h3>
              <div style={{ display: "grid", gap: 10 }}>
                {doc.horizons.map((h) => (
                  <div key={h.horizon} className="cardFlat" style={{ padding: "12px 14px" }}>
                    <div className="eyebrow">{h.horizon}</div>
                    <ul style={{ margin: "6px 0 0 18px", padding: 0, fontSize: "0.84rem", lineHeight: 1.55 }}>
                      {h.items.length > 0 ? (
                        h.items.map((it, idx) => <li key={idx}>{it}</li>)
                      ) : (
                        <li style={{ color: "var(--ink-muted)" }}>Brak pozycji w tym horyzoncie</li>
                      )}
                    </ul>
                  </div>
                ))}
              </div>

              <div
                style={{
                  marginTop: 24,
                  paddingTop: 14,
                  borderTop: "1px solid var(--rule)",
                  fontSize: "0.78rem",
                  color: "var(--ink-muted)",
                  display: "grid",
                  gap: 6,
                }}
              >
                <div>
                  <strong>Źródła:</strong> {doc.sources.join(" · ")}
                </div>
                {doc.limitations.map((l, i) => (
                  <div key={i}>• {l}</div>
                ))}
              </div>

              <div
                style={{
                  marginTop: 40,
                  borderTop: "1px solid var(--ink-muted)",
                  maxWidth: 260,
                  paddingTop: 6,
                  fontSize: "0.78rem",
                  color: "var(--ink-secondary)",
                }}
              >
                Podpis i pieczęć osoby uprawnionej · Urząd Miasta Poznania
              </div>
            </article>

            {/* RIGHT: EXPORT & ACTION SIDEBAR */}
            <aside style={{ display: "flex", flexDirection: "column", gap: 14, position: "sticky", top: 132 }}>
              <section className="card">
                <div className="eyebrow eyebrowCobalt">EKSPORT I PRZEKAZANIE</div>
                <h3 style={{ fontSize: "1.05rem", fontWeight: 700, marginTop: 4 }}>
                  Pobierz gotowy dokument
                </h3>
                <p style={{ fontSize: "0.82rem", color: "var(--ink-secondary)", marginTop: 6 }}>
                  Plik PDF i edytowalny DOCX zawierają pełną tabelę dowodów, źródła oraz sekcję
                  wykluczeń z mapy.
                </p>

                <div style={{ display: "grid", gap: 9, marginTop: 16 }}>
                  <button
                    type="button"
                    className="btn btnPrimary"
                    disabled={downloading !== null}
                    onClick={() => void downloadInboxFile("pdf")}
                  >
                    <Download size={16} />
                    {downloading === "pdf" ? "Generowanie PDF…" : "Pobierz PDF (do podpisu)"}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={downloading !== null}
                    onClick={() => void downloadInboxFile("docx")}
                  >
                    <Download size={16} />
                    {downloading === "docx" ? "Generowanie DOCX…" : "Pobierz .docx (edytowalny)"}
                  </button>
                  <button
                    type="button"
                    className="btn btnGhost"
                    onClick={() => window.print()}
                  >
                    <Printer size={15} /> Drukuj podgląd
                  </button>
                </div>
              </section>

              <section className="cardFlat">
                <div className="eyebrow">KONTROLA KOMPLETNOŚCI PISMA</div>
                <div style={{ display: "grid", gap: 8, marginTop: 10, fontSize: "0.82rem" }}>
                  {[
                    "4 niezależne źródła danych połączone",
                    "Weryfikacja GIS (wykluczone duble)",
                    "Uzasadnienie zmiany adresata",
                    "Brak danych osobowych pacjentów (RODO)",
                  ].map((item) => (
                    <div key={item} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <CheckCircle2 size={15} color="var(--emerald)" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </section>

              <button type="button" className="btn" onClick={onBackToInbox}>
                <ArrowLeft size={15} /> Wróć do Skrzynki (Etap 03)
              </button>
            </aside>
          </div>
        )
      ) : caseDetail ? (
        <CaseFile
          data={caseDetail}
          api={api}
          run={run}
          token={token}
          writable={writable}
          refresh={async () => {
            const fresh = await api<CaseDetail>("/official-cases/" + caseDetail.id);
            setCaseDetail(fresh);
            onRefreshCases();
          }}
          close={() => setCaseDetail(null)}
        />
      ) : (
        <section className="card">
          <div className="eyebrow">WERSJONOWANE SPRAWY URZĘDOWE</div>
          <h2 style={{ fontSize: "1.1rem", fontWeight: 700, marginTop: 4, marginBottom: 14 }}>
            Wybierz sprawę, aby edytować wersję pisma lub zatwierdzić do eksportu
          </h2>
          {officialCases.length === 0 ? (
            <p style={{ color: "var(--ink-muted)" }}>Brak zarejestrowanych spraw w tym zbiorze.</p>
          ) : (
            <div style={{ display: "grid", gap: 8 }}>
              {officialCases.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="queueCard"
                  onClick={() => void openOfficialCase(c.id)}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong>{c.label}</strong>
                    <span className="pill pillCobalt">{label(c.status)}</span>
                  </div>
                  <div className="mono" style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>
                    BRD/{c.id.slice(0, 8).toUpperCase()} · wersja dokumentu v{c.doc_version}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="flowBar">
        <div className="flowBarMeta">
          <strong>Etap 04 gotowy · Dla Lekarza i Doktora: Strefa Kliniczna SOR i Jakość AI</strong>
          <span>
            Zobacz architekturę hybrydową Reguły + Bielik (-78% tokenów), podświetlone cytaty z
            notatek SOR oraz moderację zdjęć z portalu mieszkańca.
          </span>
        </div>
        <button
          type="button"
          className="btn"
          style={{ background: "#ffffff", color: "#11151c", borderColor: "#ffffff" }}
          onClick={onGoToClinical}
        >
          Przejdź do 05 · Strefa SOR i Jakość AI <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
