"use client";
import { useState } from "react";
import { ArrowLeft, Check, Download, FilePenLine } from "lucide-react";
import {
  Api,
  CaseDetail,
  Doc,
  Fields,
  Run,
  label,
  localTime,
  request,
} from "./api";
import { useToast } from "./ui/ToastProvider";

const captions: Record<keyof Fields, string> = {
  recipient: "Adresat",
  subject: "Temat",
  requested_action: "Wnioskowane działanie",
  justification: "Uzasadnienie",
};

const next: Record<string, string[]> = {
  draft: ["in_review"],
  in_review: ["rejected"],
  rejected: ["reopened"],
  reopened: ["in_review"],
  exported: ["submitted"],
  submitted: ["in_progress"],
  in_progress: ["resolved"],
  resolved: ["evaluated", "reopened"],
  evaluated: ["reopened"],
};

export function CaseFile({
  data,
  api,
  run,
  token,
  writable,
  refresh,
  close,
}: {
  data: CaseDetail;
  api: Api;
  run: Run;
  token: string;
  writable: boolean;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [doc, setDoc] = useState<Doc>(data.document);
  const [ok, setOk] = useState(false);
  const [reason, setReason] = useState("");
  const c = doc.content;
  const [fields, setFields] = useState<Fields>({
    recipient: c.recipient,
    subject: c.subject,
    requested_action: c.requested_action,
    justification: c.justification,
  });

  const path = "/official-cases/" + data.id;
  const current = doc.version === data.doc_version;

  async function action(s: string) {
    await api(path + "/transition", "POST", {
      expected_version: data.version,
      status: s,
      reason: reason.trim() || "Przekazano do weryfikacji",
      confirmed: ok,
    });
    toast.success("Zmieniono status sprawy", `Nowy status: ${label(s)}`);
    await refresh();
  }

  async function download() {
    const res = await request(
      token,
      path + "/documents/" + doc.version + "/download",
    );
    const href = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = href;
    a.download = "BRD-" + data.id + "-v" + doc.version + ".docx";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 5000);
    toast.success("Pobrano plik DOCX", `BRD-${data.id}-v${doc.version}.docx`);
    await refresh();
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <button type="button" className="btn btnSm" onClick={close}>
          <ArrowLeft size={14} /> Rejestr spraw
        </button>
        <span className="pill pillCobalt">{label(data.status)}</span>
      </div>

      <div className="letterStudio">
        <article className="a4Sheet">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span className="eyebrow eyebrowCobalt">
              {doc.approved_at ? "ZATWIERDZONY DOKUMENT" : "PROJEKT DOKUMENTU"}
            </span>
            <span className="mono" style={{ fontSize: "0.78rem", color: "var(--ink-muted)" }}>
              Wersja v{doc.version}
            </span>
          </div>
          <div className="mono" style={{ fontSize: "0.82rem", color: "var(--ink-secondary)", marginTop: 6 }}>
            {c.number} · {c.date}
          </div>

          {editing ? (
            <div style={{ display: "grid", gap: 14, marginTop: 18 }}>
              <h2 style={{ margin: 0 }}>Edycja projektu pisma</h2>
              {(Object.keys(captions) as (keyof Fields)[]).map((k) => (
                <label key={k} style={{ display: "grid", gap: 6, fontSize: "0.84rem", fontWeight: 600 }}>
                  {captions[k]}
                  <textarea
                    rows={k === "justification" ? 4 : 2}
                    value={fields[k]}
                    onChange={(e) => setFields({ ...fields, [k]: e.target.value })}
                  />
                </label>
              ))}
              <div style={{ display: "flex", gap: 10 }}>
                <button
                  type="button"
                  className="btn btnPrimary"
                  onClick={() =>
                    run(async () => {
                      await api(path, "PATCH", {
                        ...fields,
                        expected_version: data.version,
                      });
                      setEditing(false);
                      toast.success("Zapisano nową wersję", "Utworzono kolejną wersję pisma w rejestrze.");
                      await refresh();
                    })
                  }
                >
                  Zapisz wersję
                </button>
                <button type="button" className="btn" onClick={() => setEditing(false)}>
                  Anuluj
                </button>
              </div>
            </div>
          ) : (
            <>
              <h2>{c.subject}</h2>
              <p style={{ marginBottom: 14 }}>
                <strong>Adresat:</strong> {c.recipient}
              </p>
              <h3 style={{ fontSize: "0.95rem", fontWeight: 700, marginTop: 18, marginBottom: 6 }}>
                Problem i zakres
              </h3>
              <p style={{ fontSize: "0.9rem", color: "var(--ink-secondary)" }}>
                {c.problem}. {c.location} ({c.period})
              </p>
              <table className="dataTable" style={{ marginTop: 12 }}>
                <tbody>
                  {Object.entries(c.evidence).map(([k, v]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td className="mono" style={{ fontWeight: 600 }}>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h3 style={{ fontSize: "0.95rem", fontWeight: 700, marginTop: 18, marginBottom: 6 }}>
                Wnioskowane działanie
              </h3>
              <p style={{ lineHeight: 1.6 }}>{c.requested_action}</p>
              <h3 style={{ fontSize: "0.95rem", fontWeight: 700, marginTop: 18, marginBottom: 6 }}>
                Uzasadnienie
              </h3>
              <p style={{ lineHeight: 1.6 }}>{c.justification}</p>
              <div className="a4NotRequested">
                <div className="eyebrow" style={{ color: "var(--vermilion)", marginBottom: 4 }}>
                  ROZWAŻONE ALTERNATYWY I OGRANICZENIA
                </div>
                {c.alternatives.map((a) => (
                  <p key={a.title} style={{ fontSize: "0.85rem", color: "#5e1813" }}>
                    <strong>{a.title}</strong> — {a.limitation}
                  </p>
                ))}
              </div>
            </>
          )}
        </article>

        <aside style={{ display: "grid", gap: 14 }}>
          <section className="card">
            <div className="eyebrow eyebrowCobalt">OBSŁUGA DOKUMENTU</div>
            <label style={{ display: "grid", gap: 6, marginTop: 10, fontSize: "0.82rem", fontWeight: 600 }}>
              Wersja pisma
              <select
                value={doc.version}
                onChange={(e) =>
                  run(async () => {
                    setDoc(await api<Doc>(path + "/documents/" + e.target.value));
                    setEditing(false);
                  })
                }
              >
                {data.versions.map((v) => (
                  <option key={v} value={v}>
                    Wersja v{v}
                  </option>
                ))}
              </select>
            </label>

            {writable && (
              <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
                <button type="button" className="btn" onClick={() => run(download)}>
                  <Download size={15} /> Pobierz DOCX
                </button>
                {current && !editing && (
                  <button type="button" className="btn" onClick={() => setEditing(true)}>
                    <FilePenLine size={15} /> Edytuj projekt
                  </button>
                )}
                {current && !editing && ["in_review", "exported"].includes(data.status) && (
                  <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: "0.8rem", marginTop: 6 }}>
                    <input
                      type="checkbox"
                      checked={ok}
                      onChange={(e) => setOk(e.target.checked)}
                    />
                    <span>
                      {data.status === "in_review"
                        ? "Potwierdzam treść i właściwość adresata."
                        : "Potwierdzam faktyczne przekazanie dokumentu."}
                    </span>
                  </label>
                )}
                {current && !editing && data.status === "in_review" && (
                  <button
                    type="button"
                    className="btn btnEmerald"
                    disabled={!ok}
                    onClick={() =>
                      run(async () => {
                        await api(path + "/approve", "POST", {
                          confirmed: ok,
                          expected_version: data.version,
                          document_hash: doc.hash,
                        });
                        toast.success("Wersja zatwierdzona", "Dokument gotowy do oficjalnego eksportu.");
                        await refresh();
                      })
                    }
                  >
                    <Check size={15} /> Zatwierdź wersję
                  </button>
                )}
                {current &&
                  !editing &&
                  next[data.status]?.some((s) => s !== "in_review") && (
                    <input
                      type="text"
                      placeholder="Powód zmiany statusu…"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  )}
                {current &&
                  !editing &&
                  next[data.status]?.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="btn btnSm"
                      disabled={
                        (s !== "in_review" && reason.trim().length < 3) ||
                        (s === "submitted" && !ok)
                      }
                      onClick={() => run(() => action(s))}
                    >
                      {s === "in_review"
                        ? "Przekaż do zatwierdzenia"
                        : s === "submitted"
                          ? "Oznacz przekazanie"
                          : label(s)}
                    </button>
                  ))}
              </div>
            )}
          </section>

          <section className="cardFlat">
            <div className="eyebrow" style={{ marginBottom: 10 }}>
              HISTORIA SPRAWY
            </div>
            <div style={{ display: "grid", gap: 10 }}>
              {data.history
                .slice()
                .reverse()
                .map((h, i) => (
                  <div
                    key={i}
                    style={{
                      borderLeft: "2px solid var(--cobalt)",
                      paddingLeft: 10,
                      fontSize: "0.8rem",
                    }}
                  >
                    <strong>{label(h.to_status)}</strong>
                    <div className="mono" style={{ fontSize: "0.7rem", color: "var(--ink-muted)" }}>
                      {localTime(h.created_at)} · {h.actor}
                    </div>
                    <div style={{ color: "var(--ink-secondary)", marginTop: 2 }}>{h.reason}</div>
                  </div>
                ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
