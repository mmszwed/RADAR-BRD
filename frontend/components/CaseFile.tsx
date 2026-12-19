"use client";
import { useState } from "react";
import { ArrowLeft, Download, FilePenLine, Check } from "lucide-react";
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
  const [editing, setEditing] = useState(false),
    [doc, setDoc] = useState<Doc>(data.document),
    [ok, setOk] = useState(false),
    [reason, setReason] = useState("");
  const c = doc.content,
    [fields, setFields] = useState<Fields>({
      recipient: c.recipient,
      subject: c.subject,
      requested_action: c.requested_action,
      justification: c.justification,
    });
  const path = "/official-cases/" + data.id,
    current = doc.version === data.doc_version;
  async function action(s: string) {
    await api(path + "/transition", "POST", {
      expected_version: data.version,
      status: s,
      reason: reason.trim() || "Przekazano do weryfikacji",
      confirmed: ok,
    });
    await refresh();
  }
  async function download() {
    const res = await request(
        token,
        path + "/documents/" + doc.version + "/download",
      ),
      href = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = href;
    a.download = "BRD-" + data.id + "-v" + doc.version + ".docx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 3000);
    await refresh();
  }
  return (
    <div className="stack">
      <div className="split">
        <button onClick={close}>
          <ArrowLeft size={15} />
          Kolejka spraw
        </button>
        <span className="tag">{label(data.status)}</span>
      </div>
      <div className="doclayout">
        <article className="paper">
          <div className="split">
            <span className="kicker">
              {doc.approved_at ? "Zatwierdzony dokument" : "Projekt dokumentu"}
            </span>
            <small>Wersja {doc.version}</small>
          </div>
          <p className="mono">
            {c.number} · {c.date}
          </p>
          {c.mode === "synthetic" && <small>DANE SYNTETYCZNE</small>}
          {editing ? (
            <>
              <h2>Edycja projektu</h2>
              {(Object.keys(captions) as (keyof Fields)[]).map((k) => (
                <label key={k}>
                  {captions[k]}
                  <textarea
                    value={fields[k]}
                    onChange={(e) =>
                      setFields({ ...fields, [k]: e.target.value })
                    }
                  />
                </label>
              ))}
              <div className="actions">
                <button
                  className="primary"
                  onClick={() =>
                    run(async () => {
                      await api(path, "PATCH", {
                        ...fields,
                        expected_version: data.version,
                      });
                      setEditing(false);
                      await refresh();
                    })
                  }
                >
                  Zapisz wersję
                </button>
                <button onClick={() => setEditing(false)}>Anuluj</button>
              </div>
            </>
          ) : (
            <>
              <h2>{c.subject}</h2>
              <p>
                <b>Adresat</b>
                <br />
                {c.recipient}
              </p>
              <h3>Problem i zakres</h3>
              <p>
                {c.problem}. {c.location}
              </p>
              <p>
                {c.period} ·{" "}
                {c.time_basis === "contact_date"
                  ? "data kontaktu SOR"
                  : "data zdarzenia"}
              </p>
              <table>
                <tbody>
                  {Object.entries(c.evidence).map(([k, v]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h3>Wnioskowane działanie</h3>
              <p>{c.requested_action}</p>
              <h3>Uzasadnienie</h3>
              <p>{c.justification}</p>
              <h3>Rozważone alternatywy</h3>
              {c.alternatives.map((a) => (
                <p key={a.title}>
                  {a.title} — {a.limitation}
                </p>
              ))}
              <h3>Źródło i ograniczenia</h3>
              <p>
                {c.source} · {localTime(c.snapshot_at)}
              </p>
              {c.limitations.map((l) => (
                <p key={l}>{l}</p>
              ))}
              <p>Termin: {c.deadline}</p>
              <p className="signature">Data i podpis osoby uprawnionej</p>
            </>
          )}
        </article>
        <aside className="stack">
          <section className="panel">
            <h3>Obsługa dokumentu</h3>
            <label>
              Wersja
              <select
                value={doc.version}
                onChange={(e) =>
                  run(async () => {
                    setDoc(
                      await api<Doc>(path + "/documents/" + e.target.value),
                    );
                    setEditing(false);
                  })
                }
              >
                {data.versions.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            {writable && (
              <div className="vertical">
                <button onClick={() => run(download)}>
                  <Download size={16} />
                  Pobierz DOCX
                </button>
                {current &&
                  !editing &&
                  [
                    "draft",
                    "in_review",
                    "approved",
                    "exported",
                    "reopened",
                  ].includes(data.status) && (
                    <button onClick={() => setEditing(true)}>
                      <FilePenLine size={16} />
                      Edytuj projekt
                    </button>
                  )}
                {current && !editing && (
                  <>
                    {["in_review", "exported"].includes(data.status) && (
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={ok}
                          onChange={(e) => setOk(e.target.checked)}
                        />
                        {data.status === "in_review"
                          ? "Potwierdzam treść i właściwość adresata."
                          : "Potwierdzam faktyczne przekazanie dokumentu."}
                      </label>
                    )}
                    {data.status === "in_review" && (
                      <button
                        className="primary"
                        disabled={!ok}
                        onClick={() =>
                          run(async () => {
                            await api(path + "/approve", "POST", {
                              confirmed: ok,
                              expected_version: data.version,
                              document_hash: doc.hash,
                            });
                            await refresh();
                          })
                        }
                      >
                        <Check size={16} />
                        Zatwierdź wersję
                      </button>
                    )}
                    {next[data.status]?.some((s) => s !== "in_review") && (
                      <label>
                        Powód zmiany
                        <input
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </label>
                    )}
                    {next[data.status]?.map((s) => (
                      <button
                        key={s}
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
                  </>
                )}
              </div>
            )}
          </section>
          <section className="panel">
            <h3>Historia sprawy</h3>
            {data.history
              .slice()
              .reverse()
              .map((h, i) => (
                <div className="timeline" key={i}>
                  <strong>{label(h.to_status)}</strong>
                  <small>
                    {localTime(h.created_at)} · {h.actor}
                  </small>
                  <p>{h.reason}</p>
                </div>
              ))}
          </section>
        </aside>
      </div>
    </div>
  );
}
