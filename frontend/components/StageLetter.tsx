"use client";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Ban, Download, Printer } from "lucide-react";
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
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 5000);
      toast.success(`Pobrano ${ext.toUpperCase()}`, filename);
    } catch (e) {
      toast.error("Błąd pobierania", e instanceof Error ? e.message : "");
    } finally {
      setDownloading(null);
    }
  }

  async function openOfficialCase(id: string) {
    try {
      setCaseDetail(await api<CaseDetail>("/official-cases/" + id));
      setMode("official");
    } catch (e) {
      toast.error("Błąd wczytywania sprawy", e instanceof Error ? e.message : "");
    }
  }

  const notRequestedParagraph = doc?.body.find((p) =>
    p.toLowerCase().includes("nie wnioskujemy"),
  );
  const regularParagraphs = doc?.body.filter((p) => p !== notRequestedParagraph) ?? [];

  return (
    <div className="stageEnter">
      <div className="stageHeader" style={{ marginBottom: 18, paddingBottom: 14 }}>
        <h1 className="stageHeadline" style={{ marginTop: 0 }}>
          Pismo urzędowe
        </h1>
        <div className="segmented">
          <button
            type="button"
            className={mode === "inbox" ? "segActive" : ""}
            onClick={() => setMode("inbox")}
          >
            Podgląd A4
          </button>
          <button
            type="button"
            className={mode === "official" ? "segActive" : ""}
            onClick={() => setMode("official")}
          >
            Rejestr ({officialCases.length})
          </button>
        </div>
      </div>

      {mode === "inbox" ? (
        !passport || !doc ? (
          <div className="card" style={{ padding: 48, textAlign: "center" }}>
            <p style={{ color: "var(--ink-muted)", marginBottom: 12 }}>
              Wybierz sprawę w Skrzynce, aby wygenerować pismo.
            </p>
            <button type="button" className="btn btnPrimary" onClick={onBackToInbox}>
              <ArrowLeft size={15} /> Wróć do Skrzynki
            </button>
          </div>
        ) : (
          <div className="letterStudio">
            <article className="a4Sheet">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  paddingBottom: 14,
                  borderBottom: "1px solid var(--rule-strong)",
                  fontSize: "0.82rem",
                }}
              >
                <div className="mono" style={{ fontWeight: 600 }}>
                  {doc.number}
                </div>
                <div className="mono" style={{ color: "var(--ink-secondary)" }}>
                  Poznań, {doc.date}
                </div>
              </div>

              <div style={{ marginTop: 18, fontSize: "0.9rem" }}>
                <div style={{ fontSize: "0.74rem", color: "var(--ink-muted)" }}>Adresat</div>
                <strong>{doc.recipient}</strong>
              </div>

              <h2>{doc.subject}</h2>

              <div style={{ display: "grid", gap: 12, lineHeight: 1.65, fontSize: "0.92rem" }}>
                {regularParagraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>

              {notRequestedParagraph && (
                <div className="a4NotRequested">
                  <div
                    className="eyebrow"
                    style={{ color: "var(--vermilion)", marginBottom: 5 }}
                  >
                    <Ban size={12} /> O CO NIE WNIOSKUJEMY I DLACZEGO
                  </div>
                  <p style={{ fontSize: "0.86rem", lineHeight: 1.5, color: "#5e1813" }}>
                    {notRequestedParagraph.replace(/^O co NIE wnioskujemy i dlaczego:\s*/i, "")}
                  </p>
                </div>
              )}

              <table className="dataTable" style={{ marginTop: 18 }}>
                <tbody>
                  {doc.evidence.map((e, i) => (
                    <tr key={i}>
                      <td style={{ color: "var(--ink-secondary)" }}>{e.label}</td>
                      <td className="mono" style={{ fontWeight: 600 }}>{e.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div
                style={{
                  marginTop: 38,
                  borderTop: "1px solid var(--ink-muted)",
                  maxWidth: 240,
                  paddingTop: 6,
                  fontSize: "0.78rem",
                  color: "var(--ink-secondary)",
                }}
              >
                Podpis osoby uprawnionej
              </div>
            </article>

            <aside style={{ display: "grid", gap: 12, position: "sticky", top: 120 }}>
              <section className="card" style={{ display: "grid", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, paddingBottom: 8, borderBottom: "1px solid var(--rule)" }}>
                  <span style={{ fontSize: "0.78rem", color: "var(--ink-muted)" }}>Status sprawy</span>
                  <span
                    className={`pill ${
                      passport.status === "approved"
                        ? "pillEmerald"
                        : passport.status === "rejected"
                          ? "pillVermilion"
                          : "pillCobalt"
                    }`}
                  >
                    {passport.status === "approved"
                      ? "Zatwierdzona"
                      : passport.status === "rejected"
                        ? "Odrzucona"
                        : "Nowa"}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btnPrimary"
                  disabled={downloading !== null}
                  onClick={() => void downloadInboxFile("pdf")}
                >
                  <Download size={15} />
                  {downloading === "pdf" ? "Generowanie…" : "Pobierz PDF"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={downloading !== null}
                  onClick={() => void downloadInboxFile("docx")}
                >
                  <Download size={15} />
                  {downloading === "docx" ? "Generowanie…" : "Pobierz DOCX"}
                </button>
                <button type="button" className="btn btnGhost" onClick={() => window.print()}>
                  <Printer size={15} /> Drukuj
                </button>
              </section>

              <button type="button" className="btn" onClick={onBackToInbox}>
                <ArrowLeft size={15} /> Wróć do Skrzynki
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
            setCaseDetail(await api<CaseDetail>("/official-cases/" + caseDetail.id));
            onRefreshCases();
          }}
          close={() => setCaseDetail(null)}
        />
      ) : (
        <section className="card">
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
                  BRD/{c.id.slice(0, 8).toUpperCase()} · v{c.doc_version}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 22 }}>
        <button type="button" className="btn" onClick={onGoToClinical}>
          Dalej: 05 Strefa SOR <ArrowRight size={15} />
        </button>
      </div>
    </div>
  );
}
