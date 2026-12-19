"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Download, FileText, Inbox } from "lucide-react";
import { Badge } from "./ui/badge";
import { request } from "./api";
import type { Api } from "./api";

type Kind = "defect" | "request";
type Status = "new" | "approved" | "rejected";
type InboxItem = {
  id: string;
  kind: Kind;
  status: Status;
  problem_code: string | null;
  problem_label: string | null;
  title: string;
  address: string | null;
  district: string | null;
  report_count: number;
  support_sum: number | null;
  sor_cases: number | null;
  recipient: string | null;
  recipient_reason: string | null;
  threshold_reason: string | null;
  first_at: string | null;
  last_at: string | null;
};
type Horizon = {
  title: string;
  unit: string;
  status: "justified" | "rejected" | "no_check" | "proposed";
  reason: string;
};
type Doc = {
  number: string;
  date: string;
  recipient: string;
  subject: string;
  body: string[];
  evidence: { label: string; value: string }[];
  horizons: { horizon: string; items: string[] }[];
  sources: string[];
  limitations: string[];
};
type Passport = InboxItem & {
  latitude: number | null;
  longitude: number | null;
  radius_m: number | null;
  statuses: { label: string; count: number }[];
  years: { year: number; count: number }[];
  handlers: { name: string; count: number }[];
  sor: {
    dataset: string | null;
    cases: number;
    examples: {
      label: string | null;
      vehicle: string | null;
      mechanism: string | null;
      contact_date: string | null;
    }[];
  } | null;
  counters: {
    name: string;
    daily_avg: number | null;
    distance_m: number | null;
  }[];
  horizons: {
    immediate: Horizon[];
    organizational: Horizon[];
    infrastructure: Horizon[];
  };
  sources: { name: string; detail: string | null; url: string | null }[];
  history: {
    at: string;
    actor: string | null;
    action: string;
    reason: string | null;
  }[];
  document: Doc | null;
};
type Settings = {
  thresholds: {
    defect: { min_reports: number };
    request: { min_reports: number; min_sor_cases: number };
  };
  updated_by: string | null;
  updated_at: string | null;
  note: string;
};
type Rebuild = {
  created: number;
  updated: number;
  below_threshold: number;
  defects: number;
  requests: number;
};
type Batch = { approved: string[]; skipped: { id: string; reason: string }[] };

const statusLabels: Record<Status, string> = {
  new: "Nowa",
  approved: "Zatwierdzona",
  rejected: "Odrzucona",
};
const horizonLabels: Record<Horizon["status"], string> = {
  justified: "zasadne",
  rejected: "odrzucone",
  no_check: "bez sprawdzenia",
  proposed: "proponowane",
};
const horizonNames = {
  immediate: "Doraźne",
  organizational: "Organizacyjne",
  infrastructure: "Infrastrukturalne",
} as const;

const txt = (v: unknown) =>
  v === null || v === undefined || v === "" ? "—" : String(v);
const fmtNum = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pl-PL");
const fmtDate = (s: string | null | undefined) => {
  if (!s) return "—";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" });
};
const errText = (e: unknown) =>
  e instanceof Error ? e.message : "Nie udało się wykonać operacji.";

function Mini({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  if (!rows.length) return <p>Brak danych.</p>;
  return (
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function InboxPanel({
  api,
  token,
  ds,
  role,
}: {
  api: Api;
  token: string;
  ds: string | null;
  role: string;
}) {
  const writable = role === "officer" || role === "manager";
  const [kind, setKind] = useState<Kind>("defect"),
    [status, setStatus] = useState(""),
    [items, setItems] = useState<InboxItem[]>([]),
    [counts, setCounts] = useState({ defect: 0, request: 0 }),
    [serial, setSerial] = useState(0),
    [listErr, setListErr] = useState("");
  const [settings, setSettings] = useState<Settings | null>(null),
    [th, setTh] = useState({ dm: "", rm: "", rs: "" });
  const [picked, setPicked] = useState<string[]>([]),
    [batch, setBatch] = useState<Batch | null>(null);
  const [passport, setPassport] = useState<Passport | null>(null),
    [doc, setDoc] = useState<Doc | null>(null);
  const [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const reload = () => setSerial((s) => s + 1);
  const passportRef = useRef<HTMLElement>(null);
  const passportId = passport?.id;
  useEffect(() => {
    if (passportId)
      passportRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
  }, [passportId]);

  useEffect(() => {
    let active = true;
    api<{ items: InboxItem[]; total: number }>(
      "/inbox?kind=" + kind + (status ? "&status=" + status : ""),
    )
      .then((r) => {
        if (!active) return;
        setItems(r.items);
        setListErr("");
      })
      .catch((e: unknown) => {
        if (!active) return;
        setItems([]);
        setListErr(errText(e));
      });
    return () => {
      active = false;
    };
  }, [api, kind, status, serial]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<{ total: number }>("/inbox?kind=defect"),
      api<{ total: number }>("/inbox?kind=request"),
    ])
      .then(([d, r]) => {
        if (active) setCounts({ defect: d.total, request: r.total });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, serial]);

  useEffect(() => {
    let active = true;
    api<Settings>("/inbox/settings")
      .then((s) => {
        if (!active) return;
        setSettings(s);
        setTh({
          dm: String(s.thresholds.defect.min_reports),
          rm: String(s.thresholds.request.min_reports),
          rs: String(s.thresholds.request.min_sor_cases),
        });
      })
      .catch((e: unknown) => {
        if (active) setError(errText(e));
      });
    return () => {
      active = false;
    };
  }, [api]);

  async function act(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }
  function pickKind(k: Kind) {
    setKind(k);
    setPicked([]);
    setBatch(null);
  }
  function rebuild() {
    return api<Rebuild>(
      "/inbox/rebuild" + (ds ? "?dataset_id=" + encodeURIComponent(ds) : ""),
      "POST",
    );
  }
  const refreshInbox = () =>
    act(async () => {
      const r = await rebuild();
      setNotice(
        `Skrzynka odświeżona: nowe ${r.created}, zaktualizowane ${r.updated}, poniżej progów ${r.below_threshold}. Usterki: ${r.defects}, wnioski: ${r.requests}.`,
      );
      reload();
    });
  const saveThresholds = () =>
    act(async () => {
      const nums = [th.dm, th.rm, th.rs].map((v) =>
        v.trim() === "" ? NaN : Number(v),
      );
      if (nums.some((n) => !Number.isInteger(n) || n < 0))
        throw Error("Progi muszą być liczbami całkowitymi nieujemnymi.");
      const s = await api<Settings>("/inbox/settings", "PUT", {
        defect: { min_reports: nums[0] },
        request: { min_reports: nums[1], min_sor_cases: nums[2] },
      });
      setSettings(s);
      const r = await rebuild();
      setNotice(
        `Progi zapisane. Po przeliczeniu: nowe ${r.created}, zaktualizowane ${r.updated}.`,
      );
      reload();
    });
  const selectable = items.filter(
    (i) => i.kind === "defect" && i.status === "new",
  );
  const pickable = writable && kind === "defect";
  function togglePick(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }
  const toggleAll = () =>
    setPicked(
      picked.length === selectable.length ? [] : selectable.map((i) => i.id),
    );
  const approveBatch = () => {
    if (!window.confirm(`Zatwierdzić zbiorczo ${picked.length} usterek?`))
      return;
    return act(async () => {
      const r = await api<Batch>("/inbox/approve-batch", "POST", {
        ids: picked,
        confirmed: true,
      });
      setBatch(r);
      setPicked([]);
      reload();
    });
  };
  const open = (id: string) =>
    act(async () => {
      setDoc(null);
      setPassport(await api<Passport>("/inbox/" + id));
    });
  const decide = (st: "approved" | "rejected") => {
    if (!passport) return;
    const reason = window.prompt(
      st === "approved"
        ? "Powód zatwierdzenia (min. 3 znaki):"
        : "Powód odrzucenia (min. 3 znaki):",
      "",
    );
    if (reason === null) return;
    if (reason.trim().length < 3) {
      setError("Powód musi mieć co najmniej 3 znaki.");
      return;
    }
    const id = passport.id;
    return act(async () => {
      const r = await api<Passport>("/inbox/" + id + "/decision", "POST", {
        status: st,
        reason: reason.trim(),
      });
      setPassport(r);
      setDoc(null);
      reload();
    });
  };
  const preview = (id: string) =>
    act(async () => {
      setDoc(await api<Doc>("/inbox/" + id + "/document"));
    });
  const download = (id: string, ext: "docx" | "pdf", name: string) =>
    act(async () => {
      const res = await request(token, "/inbox/" + id + "/document." + ext);
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = href;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 3000);
    });

  const header = (icon: ReactNode, title: string) => (
    <div className="sectionTitle">
      {icon}
      <h2>{title}</h2>
    </div>
  );
  const tabBtn = (k: Kind, name: string, n: number) => (
    <button
      className={kind === k ? "primary" : ""}
      aria-pressed={kind === k}
      onClick={() => pickKind(k)}
    >
      {name} ({n})
    </button>
  );

  return (
    <div className="stack">
      {notice && (
        <p className="notice" role="status">
          {notice}
          <button onClick={() => setNotice("")} aria-label="Zamknij komunikat">
            ×
          </button>
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      <section className="panel">
        {header(<Inbox />, "Skrzynka urzędnika")}
        <div className="split">
          <div>
            {tabBtn("defect", "Usterki", counts.defect)}{" "}
            {tabBtn("request", "Wnioski", counts.request)}
          </div>
          <label>
            Status{" "}
            <select
              aria-label="Filtr statusu"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPicked([]);
              }}
            >
              <option value="">Wszystkie</option>
              <option value="new">Nowa</option>
              <option value="approved">Zatwierdzona</option>
              <option value="rejected">Odrzucona</option>
            </select>
          </label>
          <button className="primary" disabled={busy} onClick={refreshInbox}>
            <FileText size={16} /> Odśwież skrzynkę
          </button>
        </div>

        <details>
          <summary>Progi tworzenia spraw</summary>
          {settings && (
            <>
              <p>{settings.note}</p>
              <small>
                Ostatnia zmiana: {txt(settings.updated_by)} ·{" "}
                {fmtDate(settings.updated_at)}
              </small>
            </>
          )}
          <div className="filtermenu">
            <label>
              Usterka: min. zgłoszeń
              <input
                type="number"
                min={0}
                value={th.dm}
                disabled={!writable || busy}
                onChange={(e) => setTh({ ...th, dm: e.target.value })}
              />
            </label>
            <label>
              Wniosek: min. zgłoszeń
              <input
                type="number"
                min={0}
                value={th.rm}
                disabled={!writable || busy}
                onChange={(e) => setTh({ ...th, rm: e.target.value })}
              />
            </label>
            <label>
              Wniosek: min. przypadków SOR
              <input
                type="number"
                min={0}
                value={th.rs}
                disabled={!writable || busy}
                onChange={(e) => setTh({ ...th, rs: e.target.value })}
              />
            </label>
          </div>
          {writable && (
            <button
              className="primary"
              disabled={busy}
              onClick={saveThresholds}
            >
              Zapisz progi
            </button>
          )}
        </details>
      </section>

      <section className="panel">
        {header(
          <FileText />,
          kind === "defect" ? "Sprawy: usterki" : "Sprawy: wnioski",
        )}
        {pickable && (
          <div className="split">
            <button
              className="link"
              disabled={!selectable.length}
              onClick={toggleAll}
            >
              Zaznacz wszystkie nowe
            </button>
            <button
              className="primary"
              disabled={busy || !picked.length}
              onClick={approveBatch}
            >
              <Check size={16} /> Zatwierdź zaznaczone ({picked.length})
            </button>
          </div>
        )}
        {batch && (
          <div className="notice" role="status">
            Zatwierdzono: {batch.approved.length}. Pominięto:{" "}
            {batch.skipped.length}.
            {batch.skipped.map((s) => (
              <small key={s.id}>
                <br />
                {s.id.slice(0, 8)}: {s.reason}
              </small>
            ))}
            <button onClick={() => setBatch(null)} aria-label="Zamknij wynik">
              ×
            </button>
          </div>
        )}
        {listErr && <p className="notice">{listErr}</p>}
        {!listErr && items.length === 0 && (
          <p>
            Skrzynka pusta. Kliknij «Odśwież skrzynkę», aby utworzyć sprawy ze
            skupisk zgłoszeń.
          </p>
        )}
        {items.length > 0 && (
          <table>
            <thead>
              <tr>
                {pickable && <th></th>}
                <th>Tytuł</th>
                <th>Adres / osiedle</th>
                <th>Zgłoszenia</th>
                <th>Poparcie</th>
                <th>SOR w pobliżu</th>
                <th>Adresat</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr
                  key={it.id}
                  style={{ cursor: "pointer" }}
                  onClick={() => open(it.id)}
                >
                  {pickable && (
                    <td onClick={(e) => e.stopPropagation()}>
                      {it.status === "new" && (
                        <input
                          type="checkbox"
                          aria-label={"Zaznacz: " + it.title}
                          checked={picked.includes(it.id)}
                          onChange={() => togglePick(it.id)}
                        />
                      )}
                    </td>
                  )}
                  <td>
                    <strong>{it.title}</strong>
                    <br />
                    <small>{txt(it.problem_label)}</small>
                  </td>
                  <td>
                    {txt(it.address)}
                    <br />
                    <small>{txt(it.district)}</small>
                  </td>
                  <td>{fmtNum(it.report_count)}</td>
                  <td>{fmtNum(it.support_sum)}</td>
                  <td>{txt(it.sor_cases)}</td>
                  <td>
                    {txt(it.recipient)}
                    <br />
                    <small>{txt(it.recipient_reason)}</small>
                  </td>
                  <td>
                    <Badge variant="outline" className="tag">
                      {statusLabels[it.status]}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {passport && (
        <section className="panel passport" ref={passportRef}>
          <div className="split">
            <button
              onClick={() => {
                setPassport(null);
                setDoc(null);
              }}
            >
              Zamknij paszport
            </button>
            <Badge variant="outline" className="tag">
              {statusLabels[passport.status]}
            </Badge>
          </div>
          <h2>{passport.title}</h2>
          <p>
            {txt(passport.problem_label)} · {txt(passport.address)} ·{" "}
            {txt(passport.district)}
          </p>

          <h3>Dlaczego sprawa powstała</h3>
          <p>{txt(passport.threshold_reason)}</p>
          <h3>Adresat</h3>
          <p>
            <b>{txt(passport.recipient)}</b>
          </p>
          <small>{txt(passport.recipient_reason)}</small>

          <h3>Liczby</h3>
          <p>
            Zgłoszenia: {fmtNum(passport.report_count)} · Poparcie:{" "}
            {fmtNum(passport.support_sum)} · SOR w pobliżu:{" "}
            {txt(passport.sor_cases)} · Okres: {fmtDate(passport.first_at)} –{" "}
            {fmtDate(passport.last_at)} · Promień: {fmtNum(passport.radius_m)} m
          </p>
          <div className="two">
            <div>
              <h3>Lata</h3>
              <Mini
                head={["Rok", "Liczba"]}
                rows={passport.years.map((y) => [y.year, fmtNum(y.count)])}
              />
            </div>
            <div>
              <h3>Statusy</h3>
              <Mini
                head={["Status", "Liczba"]}
                rows={passport.statuses.map((s) => [s.label, fmtNum(s.count)])}
              />
            </div>
            <div>
              <h3>Podmioty obsługujące</h3>
              <Mini
                head={["Podmiot", "Liczba"]}
                rows={passport.handlers.map((h) => [h.name, fmtNum(h.count)])}
              />
            </div>
          </div>

          <h3>Przypadki SOR</h3>
          <p>
            Zbiór: {txt(passport.sor?.dataset)} · przypadków:{" "}
            {txt(passport.sor?.cases)}
          </p>
          <Mini
            head={["Opis", "Pojazd", "Mechanizm", "Data kontaktu"]}
            rows={(passport.sor?.examples ?? []).map((e) => [
              txt(e.label),
              txt(e.vehicle),
              txt(e.mechanism),
              fmtDate(e.contact_date),
            ])}
          />

          <h3>Liczniki rowerowe w pobliżu</h3>
          <Mini
            head={["Licznik", "Średnio dziennie", "Odległość (m)"]}
            rows={passport.counters.map((c) => [
              c.name,
              fmtNum(c.daily_avg),
              fmtNum(c.distance_m),
            ])}
          />

          <h3>Trzy horyzonty działań</h3>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              gap: 12,
            }}
          >
            {(["immediate", "organizational", "infrastructure"] as const).map(
              (h) => (
                <div key={h}>
                  <h4>{horizonNames[h]}</h4>
                  {passport.horizons[h].map((x, i) => (
                    <div
                      key={i}
                      style={{
                        opacity: x.status === "rejected" ? 0.45 : 1,
                        marginBottom: 10,
                      }}
                    >
                      <b>{x.title}</b> <small>· {x.unit}</small>{" "}
                      <Badge variant="outline" className="tag">
                        {horizonLabels[x.status]}
                      </Badge>
                      <p>
                        <small>{x.reason}</small>
                      </p>
                    </div>
                  ))}
                </div>
              ),
            )}
          </div>

          <h3>Źródła</h3>
          <ul>
            {passport.sources.map((s, i) => (
              <li key={i}>
                {s.name}
                {s.detail ? " — " + s.detail : ""}
                {s.url && (
                  <>
                    {" "}
                    <a href={s.url} target="_blank" rel="noopener noreferrer">
                      link
                    </a>
                  </>
                )}
              </li>
            ))}
          </ul>

          <h3>Historia</h3>
          <Mini
            head={["Data", "Kto", "Działanie", "Powód"]}
            rows={passport.history.map((h) => [
              fmtDate(h.at),
              txt(h.actor),
              txt(h.action),
              txt(h.reason),
            ])}
          />

          <div className="split">
            {writable && passport.status === "new" && (
              <>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => decide("approved")}
                >
                  Zatwierdź
                </button>
                <button disabled={busy} onClick={() => decide("rejected")}>
                  Odrzuć
                </button>
              </>
            )}
            <button disabled={busy} onClick={() => preview(passport.id)}>
              Podgląd pisma
            </button>
            <button
              disabled={busy}
              onClick={() =>
                download(
                  passport.id,
                  "docx",
                  "pismo-" + passport.id.slice(0, 8) + ".docx",
                )
              }
            >
              <Download size={16} /> Pobierz .docx
            </button>
            <button
              disabled={busy}
              onClick={() =>
                download(
                  passport.id,
                  "pdf",
                  (
                    passport.document?.number ??
                    "pismo-" + passport.id.slice(0, 8)
                  ).replace(/[\\/:*?"<>|\s]+/g, "-") + ".pdf",
                )
              }
            >
              <Download size={16} /> Pobierz PDF
            </button>
          </div>

          {doc && (
            <div className="stack">
              <h3>Podgląd pisma</h3>
              <p>
                <b>Nr {doc.number}</b> · {doc.date}
              </p>
              <p>Adresat: {doc.recipient}</p>
              <p>
                <b>Temat:</b> {doc.subject}
              </p>
              {doc.body.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
              <h3>Dowody</h3>
              <Mini
                head={["Pole", "Wartość"]}
                rows={doc.evidence.map((e) => [e.label, e.value])}
              />
              <h3>Horyzonty</h3>
              {doc.horizons.map((h) => (
                <div key={h.horizon}>
                  <b>{h.horizon}</b>
                  <ul>
                    {h.items.map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </div>
              ))}
              <h3>Źródła</h3>
              <ul>
                {doc.sources.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
              <h3>Ograniczenia</h3>
              <ul>
                {doc.limitations.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
