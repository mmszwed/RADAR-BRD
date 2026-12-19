"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Badge } from "../components/ui/badge";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChartNoAxesColumn,
  ChevronRight,
  ClipboardList,
  Database,
  FileText,
  Filter,
  FlaskConical,
  Inbox,
  LayoutDashboard,
  MapPinned,
  Megaphone,
  Menu,
  Navigation,
  Route,
  ScanLine,
  ShieldCheck,
} from "lucide-react";
import {
  client,
  loadPages,
  queryString,
  initialFilters,
  label,
  Dataset,
  List,
  Summary,
  Problem,
  CaseRow,
  CaseDetail,
  Filters,
} from "../components/api";
import { Sources, ImportResult } from "../components/Source";
import { CaseFile } from "../components/CaseFile";
import { CityReports } from "../components/CityReports";
import { CityOverview } from "../components/CityOverview";
import { InboxPanel } from "../components/Inbox";
const MapPanel = dynamic(() => import("../components/MapPanel"), {
  ssr: false,
  loading: () => <p>Wczytywanie mapy…</p>,
});
const nav = [
  { id: "home", name: "Przegląd", icon: LayoutDashboard },
  { id: "problems", name: "Problemy", icon: ScanLine },
  { id: "cases", name: "Sprawy", icon: ClipboardList },
  { id: "inbox", name: "Skrzynka", icon: Inbox },
  { id: "map", name: "Mapa", icon: MapPinned },
  { id: "reports", name: "Zgłoszenia", icon: Megaphone },
  { id: "sources", name: "Źródła i jakość", icon: Database },
] as const;
type Tab = (typeof nav)[number]["id"];
type Session = { role: string; actor: string; demo: boolean; llm_mode: string };
type Breakdown = { key: string; count: number; assertion?: string };
const desc: Record<Tab, string> = {
  home: "Przypadki SOR, udokumentowane problemy i sprawy wymagające decyzji.",
  problems:
    "Okoliczności odnotowane w dokumentacji i działania z katalogu BRD.",
  cases: "Projekty pism, zatwierdzone wersje i historia przekazania.",
  inbox: "Usterki i wnioski z progami, adresatem i zatwierdzaniem zbiorczym.",
  map: "Zweryfikowane miejsca i niezależne warstwy przestrzenne.",
  reports:
    "Publiczne zgłoszenia Smart City: filtr transportowy, skupiska i powiązanie z SOR.",
  sources: "Import dokumentacji, pokrycie pól i weryfikacja dowodów.",
};
export default function Dashboard() {
  const [tab, setTab] = useState<Tab>("home"),
    [menu, setMenu] = useState(false),
    [token, setToken] = useState("demo-analyst"),
    [secret, setSecret] = useState(""),
    [session, setSession] = useState<Session | null>(null);
  const [ds, setDs] = useState(""),
    [sets, setSets] = useState<Dataset[]>([]),
    [f, setF] = useState<Filters>(initialFilters),
    [serial, setSerial] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null),
    [problems, setProblems] = useState<Problem[]>([]),
    [cases, setCases] = useState<CaseRow[]>([]),
    [counts, setCounts] = useState([0, 0, 0]);
  const [selected, setSelected] = useState<Problem | null>(null),
    [caseData, setCaseData] = useState<CaseDetail | null>(null),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [group, setGroup] = useState("vehicle"),
    [breakdown, setBreakdown] = useState<Breakdown[]>([]),
    [status, setStatus] = useState(""),
    [more, setMore] = useState(50);
  const api = useMemo(() => client(token), [token]),
    q = queryString(ds, f),
    dataset = sets.find((x) => x.id === ds),
    identity = useRef(0),
    working = useRef(false);
  const writable = session?.role === "officer" || session?.role === "manager";
  const refresh = () => setSerial((s) => s + 1);
  useEffect(() => {
    const saved = sessionStorage.getItem("radar-role");
    if (saved?.startsWith("demo-")) setToken(saved);
    const savedDs = sessionStorage.getItem("radar-dataset");
    if (savedDs) setDs(savedDs);
  }, []);
  useEffect(() => {
    let active = true;
    setSession(null);
    setSets([]);
    setError("");
    Promise.all([
      api<Session>("/session"),
      loadPages<Dataset>(api, "/datasets?", Infinity),
    ])
      .then(([a, b]) => {
        if (!active) return;
        setSession(a);
        setSets(b.items);
        setDs((old) =>
          b.items.some((x) => x.id === old)
            ? old
            : (b.items.find((x) => x.name === "Próbka SOR · Poznań")?.id ??
              b.items[0]?.id ??
              ""),
        );
      })
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [api]);
  useEffect(() => {
    if (ds) sessionStorage.setItem("radar-dataset", ds);
  }, [ds]);
  useEffect(() => {
    let active = true;
    if (!ds || !session) {
      setSummary(null);
      setProblems([]);
      setCases([]);
      setCounts([0, 0, 0]);
      return;
    }
    setLoading(true);
    setError("");
    setSummary(null);
    setProblems([]);
    setCases([]);
    setBreakdown([]);
    setCounts([0, 0, 0]);
    Promise.all([
      api<Summary>("/analytics/summary" + q),
      loadPages<Problem>(api, "/problems" + q, more),
      loadPages<CaseRow>(
        api,
        "/official-cases" +
          q +
          (status && tab === "cases" ? "&status=" + status : ""),
        more,
      ),
      api<List<CaseRow>>("/official-cases" + q + "&status=in_review&limit=1"),
      api<List<Breakdown>>("/analytics/breakdown" + q + "&group_by=" + group),
    ])
      .then(([s, p, c, review, b]) => {
        if (active) {
          setSummary(s);
          setProblems(p.items);
          setCases(c.items);
          setCounts([p.total, c.total, review.total]);
          setBreakdown(b.items);
        }
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [q, ds, api, session, serial, group, more, status, tab]);
  function navTo(t: Tab) {
    setTab(t);
    setSelected(null);
    setCaseData(null);
    setMenu(false);
    setMore(50);
    setError("");
  }
  function login(value: string) {
    identity.current++;
    setSecret("");
    setCaseData(null);
    setSelected(null);
    setSummary(null);
    setProblems([]);
    setCases([]);
    setNotice("");
    setToken(value);
    setTab("home");
    if (value.startsWith("demo-")) sessionStorage.setItem("radar-role", value);
    else sessionStorage.removeItem("radar-role");
  }
  async function run(task: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Błąd połączenia.");
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function imported(r: ImportResult) {
    const context = identity.current;
    setNotice(
      "Import: " +
        r.rows_valid +
        " poprawnych wierszy, " +
        r.rows_invalid +
        " błędnych. Oczekiwanie na ekstrakcję…",
    );
    const list = await loadPages<Dataset>(api, "/datasets?", Infinity);
    if (context !== identity.current) return;
    setSets(list.items);
    setDs(r.dataset_id);
    setF(initialFilters);
    while (context === identity.current) {
      const job = await api<{
        status: string;
        progress: number;
        last_error_code: string;
      }>("/jobs/" + r.job_id);
      if (context !== identity.current) return;
      if (job.status === "succeeded") {
        await api(
          "/problems/recompute" + queryString(r.dataset_id, initialFilters),
          "POST",
        );
        setNotice(
          "Ekstrakcja zakończona. Przeliczono problemy dla wybranego zbioru.",
        );
        refresh();
        return;
      }
      if (["failed", "cancelled"].includes(job.status))
        throw Error("Przetwarzanie przerwane: " + job.last_error_code);
      setNotice(
        "Ekstrakcja · " + label(job.status) + " · " + job.progress + "%",
      );
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  const demo = () =>
    run(async () => {
      await imported(await api<ImportResult>("/demo/import", "POST"));
    });
  async function openCase(id: string) {
    const c = await api<CaseDetail>("/official-cases/" + id);
    setCaseData(c);
    setTab("cases");
    setSelected(null);
  }
  function openProblem(p: Problem) {
    setSelected(p);
    setTab("problems");
    setCaseData(null);
  }
  function updateFilter(k: keyof Filters, v: string) {
    setF({ ...f, [k]: v });
    setSelected(null);
    setCaseData(null);
  }
  const title = caseData
    ? "Karta sprawy"
    : selected
      ? "Paszport problemu"
      : nav.find((x) => x.id === tab)!.name;
  const select = (k: keyof Filters, title: string, values: string[]) => (
    <label>
      {title}
      <select value={f[k]} onChange={(e) => updateFilter(k, e.target.value)}>
        <option value="">Wszystkie</option>
        {values.map((v) => (
          <option key={v} value={v}>
            {label(v)}
          </option>
        ))}
      </select>
    </label>
  );
  const queue = (
    <div className="rows">
      {cases.length ? (
        cases.map((c) => (
          <button
            className="row"
            key={c.id}
            onClick={() => run(() => openCase(c.id))}
          >
            <span className="tile">
              <FileText size={18} />
            </span>
            <span className="grow">
              <strong>{c.label}</strong>
              <small>
                BRD/{c.id.slice(0, 8).toUpperCase()} · wersja {c.doc_version}
              </small>
            </span>
            <Badge variant="outline" className="tag">
              {label(c.status)}
            </Badge>
            <ChevronRight size={16} />
          </button>
        ))
      ) : (
        <p>Brak spraw w wybranym zakresie.</p>
      )}
    </div>
  );
  return (
    <div className="shell">
      <aside className={"sidebar " + (menu ? "shown" : "")}>
        <div className="brand">
          <div className="brandIcon">
            <Route size={26} />
          </div>
          <div>
            RADAR <b>BRD</b>
            <small>POZNAŃ</small>
          </div>
        </div>
        <nav aria-label="Nawigacja główna">
          {nav.map((n) => (
            <button
              key={n.id}
              className={tab === n.id ? "active" : ""}
              onClick={() => navTo(n.id)}
            >
              <n.icon size={19} />
              {n.name}
            </button>
          ))}
        </nav>
        <div className="role">
          <ShieldCheck size={18} />
          <label>
            Uprawnienia
            <select
              aria-label="Rola demonstracyjna"
              disabled={busy}
              value={token.startsWith("demo-") ? token : "custom"}
              onChange={(e) => login(e.target.value)}
            >
              <option value="demo-analyst">Analityk · demo</option>
              <option value="demo-officer">Urzędnik · demo</option>
              <option value="demo-manager">Kierownik · demo</option>
              {!token.startsWith("demo-") && (
                <option value="custom">Konto imienne</option>
              )}
            </select>
          </label>
        </div>
        {session?.demo && (
          <Link className="portalLink" href="/mieszkancy">
            Portal mieszkańca ↗
          </Link>
        )}
        <details className="login">
          <summary>Konto imienne</summary>
          <label>
            Token dostępu
            <input
              type="password"
              autoComplete="off"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
          </label>
          <button disabled={busy || !secret} onClick={() => login(secret)}>
            Zaloguj
          </button>
        </details>
      </aside>
      <div className="workspace">
        <header className="top">
          <button
            className="mobileMenu"
            onClick={() => setMenu(!menu)}
            aria-label="Menu"
          >
            <Menu />
          </button>
          <span>
            <Navigation size={15} /> Poznań <ChevronRight size={14} /> Panel BRD
          </span>
          <span className="mode">
            <i />
            {session?.llm_mode === "mock"
              ? "Tryb demonstracyjny · mock"
              : session?.llm_mode === "pcss"
                ? "Model PCSS · Bielik"
                : "Panel analityczny"}
          </span>
        </header>
        <main aria-busy={busy || loading}>
          <div className="heading">
            <div>
              <div className="kicker">Bezpieczeństwo ruchu drogowego</div>
              <h1>{title}</h1>
              <p>
                {caseData
                  ? caseData.document.content.number
                  : selected
                    ? selected.label
                    : desc[tab]}
              </p>
            </div>
            {tab === "home" && session?.role === "analyst" && (
              <button className="primary" onClick={() => navTo("sources")}>
                <Database size={16} /> Importuj dane
              </button>
            )}
          </div>
          {error && (
            <div role="alert" className="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="notice" role="status">
              {notice}
              <button
                onClick={() => setNotice("")}
                aria-label="Zamknij komunikat"
              >
                ×
              </button>
            </div>
          )}
          {!caseData && !selected && (
            <div className="filterbar">
              <label>
                <Database size={15} /> Zbiór
                <select
                  aria-label="Zbiór danych"
                  value={ds}
                  disabled={busy}
                  onChange={(e) => {
                    setDs(e.target.value);
                    setF(initialFilters);
                  }}
                >
                  {!sets.length && <option value="">Brak zbiorów</option>}
                  {sets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              {dataset && (
                <span className="synthetic">
                  {dataset.mode === "synthetic"
                    ? "Dane syntetyczne"
                    : "Dane rzeczywiste"}
                </span>
              )}
              <details>
                <summary>
                  <Filter size={15} />
                  Filtry
                </summary>
                <div className="filtermenu">
                  <label>
                    Od
                    <input
                      type="date"
                      value={f.date_from}
                      onChange={(e) =>
                        updateFilter("date_from", e.target.value)
                      }
                    />
                  </label>
                  <label>
                    Do
                    <input
                      type="date"
                      value={f.date_to}
                      onChange={(e) => updateFilter("date_to", e.target.value)}
                    />
                  </label>
                  <label>
                    Podstawa czasu
                    <select
                      value={f.time_basis}
                      onChange={(e) =>
                        updateFilter("time_basis", e.target.value)
                      }
                    >
                      <option value="contact_date">Data kontaktu SOR</option>
                      <option value="event_date">Data zdarzenia</option>
                    </select>
                  </label>
                  {select("vehicle", "Pojazd", [
                    "bicycle",
                    "e_bicycle",
                    "scooter",
                    "e_scooter",
                    "other",
                    "unknown",
                  ])}
                  {select("age_band", "Wiek", [
                    "0-17",
                    "18-29",
                    "30-39",
                    "40-49",
                    "50-64",
                    "65+",
                    "unknown",
                  ])}
                  {select("mechanism", "Mechanizm", [
                    "fall",
                    "collision_motor_vehicle",
                    "collision_other",
                    "pedestrian_collision",
                    "other",
                    "unknown",
                  ])}
                  {select("problem", "Okoliczność", [
                    "surface_defect",
                    "tram_tracks",
                    "obstacle",
                    "slip",
                    "loss_of_control",
                    "vehicle_interaction",
                    "other",
                    "unknown",
                  ])}
                  <label>
                    Dzielnica
                    <input
                      value={f.district}
                      onChange={(e) => updateFilter("district", e.target.value)}
                    />
                  </label>
                  <button onClick={() => setF(initialFilters)}>
                    Wyczyść filtry
                  </button>
                </div>
              </details>
            </div>
          )}
          {loading && <p role="status">Wczytywanie danych…</p>}
          {tab === "inbox" ? (
            <InboxPanel
              api={api}
              token={token}
              ds={ds || null}
              role={session?.role ?? ""}
            />
          ) : tab === "reports" ? (
            <CityReports
              api={api}
              ds={ds || null}
              analyst={session?.role === "analyst"}
            />
          ) : tab === "sources" ? (
            <Sources
              key={token + ds}
              api={api}
              token={token}
              run={run}
              onImport={imported}
              onDemo={demo}
              ds={ds}
              summary={summary}
              real={!session?.demo}
              analyst={session?.role === "analyst"}
              updated={refresh}
            />
          ) : !ds ? (
            <>
              {tab === "home" && (
                <CityOverview api={api} onOpen={(t) => navTo(t)} />
              )}
              <section className="panel empty">
                <div className="tile">
                  <Database />
                </div>
                <h2>Wybierz źródło danych</h2>
                <p>
                  Do rozpoczęcia analizy potrzebny jest zbiór przypadków SOR.
                </p>
                {session?.role === "analyst" && (
                  <button className="primary" disabled={busy} onClick={demo}>
                    <FlaskConical size={16} />
                    Wczytaj próbkę SOR
                  </button>
                )}
              </section>
            </>
          ) : (
            <>
              {tab === "home" && (
                <div className="stack">
                  <CityOverview api={api} onOpen={(t) => navTo(t)} />
                  <div className="metrics">
                    {[
                      {
                        name: "Przypadki SOR",
                        n: summary?.case_count,
                        icon: Activity,
                        sub: "Unikalne kontakty w zbiorze",
                      },
                      {
                        name: "Do zatwierdzenia",
                        n: counts[2],
                        icon: FileText,
                        sub: "Sprawy w weryfikacji",
                      },
                      {
                        name: "Problemy",
                        n: counts[0],
                        icon: ScanLine,
                        sub: "Grupy opisanych okoliczności",
                      },
                    ].map((x) => (
                      <section className="metric" key={x.name}>
                        <div className="split">
                          <strong>{x.name}</strong>
                          <x.icon size={18} />
                        </div>
                        <b>{loading ? "…" : (x.n ?? "—")}</b>
                        <small>{x.sub}</small>
                      </section>
                    ))}
                  </div>
                  <div className="two">
                    <section className="focus">
                      <div className="kicker">
                        <ScanLine size={16} />
                        Dominujący problem
                      </div>
                      <h2>
                        {summary?.top_problem?.label ??
                          "Brak udokumentowanych okoliczności"}
                      </h2>
                      <p>
                        {summary?.top_problem
                          ? summary.top_problem.case_count +
                            " z " +
                            summary.case_count +
                            " przypadków w zakresie zbioru."
                          : "Sprawdź zakres danych i kolejkę weryfikacji."}
                      </p>
                      {problems[0] ? (
                        <button onClick={() => openProblem(problems[0])}>
                          Otwórz paszport <ArrowRight size={16} />
                        </button>
                      ) : (
                        <button
                          onClick={() =>
                            run(async () => {
                              await api("/problems/recompute" + q, "POST");
                              refresh();
                            })
                          }
                        >
                          Przelicz problemy
                        </button>
                      )}
                    </section>
                    <section className="panel">
                      <div className="sectionTitle">
                        <ChartNoAxesColumn />
                        <h2>Rozkład przypadków</h2>
                      </div>
                      <select
                        aria-label="Grupowanie"
                        value={group}
                        onChange={(e) => setGroup(e.target.value)}
                      >
                        {[
                          ["vehicle", "Pojazd"],
                          ["injury", "Uraz i status"],
                          ["mechanism", "Mechanizm"],
                          ["time", "Czas"],
                          ["age_band", "Wiek"],
                        ].map(([v, n]) => (
                          <option key={v} value={v}>
                            {n}
                          </option>
                        ))}
                      </select>
                      {breakdown.map((b) => (
                        <div className="bar" key={b.key + b.assertion}>
                          <div className="split">
                            <span>
                              {label(b.key ?? "unknown")}
                              {b.assertion ? " · " + label(b.assertion) : ""}
                            </span>
                            <b>{b.count}</b>
                          </div>
                          <i
                            style={{
                              width:
                                (100 * b.count) /
                                  Math.max(1, summary?.case_count ?? 1) +
                                "%",
                            }}
                          />
                        </div>
                      ))}
                      {!breakdown.length && <p>Brak przypadków w zakresie.</p>}
                    </section>
                  </div>
                  <section className="panel">
                    <div className="split">
                      <h2>Kolejka spraw</h2>
                      <button className="link" onClick={() => navTo("cases")}>
                        Wszystkie sprawy <ArrowUpRight size={15} />
                      </button>
                    </div>
                    {queue}
                  </section>
                  <MapPanel
                    api={api}
                    q={q}
                    unknown={summary?.unknown_location_count ?? 0}
                  />
                </div>
              )}
              {tab === "map" && (
                <MapPanel
                  expanded
                  api={api}
                  q={q}
                  unknown={summary?.unknown_location_count ?? 0}
                />
              )}
              {tab === "problems" &&
                (selected ? (
                  <section className="panel passport">
                    <button onClick={() => setSelected(null)}>
                      Wróć do problemów
                    </button>
                    <h2>{selected.label}</h2>
                    <p>
                      {selected.case_count} z {selected.denominator} przypadków
                      SOR · {selected.period_start ?? "brak daty"} –{" "}
                      {selected.period_end ?? "brak daty"}
                    </p>
                    <p>
                      Potwierdzony uraz: {selected.confirmed_injury_case_count}{" "}
                      · Ustalona lokalizacja:{" "}
                      {selected.confirmed_location_count}
                    </p>
                    <p>
                      Mechanizm:{" "}
                      {selected.mechanisms
                        .map((m) => label(m.code) + " (" + m.count + ")")
                        .join(", ")}
                    </p>
                    {selected.ranking.map((a, i) => (
                      <div className="recommend" key={a.code}>
                        <small>
                          {i
                            ? "Wariant alternatywny"
                            : "Rekomendowane działanie"}
                        </small>
                        <h3>{a.title}</h3>
                        <p>{a.rationale}</p>
                        <p>{a.candidate_unit}</p>
                        <details>
                          <summary>Składniki oceny · {a.score}</summary>
                          {Object.entries(a.components).map(([k, v]) => (
                            <p key={k}>
                              {
                                {
                                  directness: "Bezpośredniość",
                                  coverage: "Pokrycie",
                                  share: "Udział",
                                }[k]
                              }
                              : {v.toFixed(2)} × {a.weights[k]}
                            </p>
                          ))}
                        </details>
                      </div>
                    ))}
                    <h3>Alternatywy i ograniczenia</h3>
                    {selected.ranking[0].alternatives.map((a) => (
                      <p key={a.title}>
                        <b>{a.title}.</b> {a.limitation}
                      </p>
                    ))}
                    {selected.limitations.map((l) => (
                      <p key={l}>{l}</p>
                    ))}
                    <p>
                      Źródło: {selected.source} · katalog demonstracyjny{" "}
                      {selected.catalog_version}
                    </p>
                    {writable ? (
                      <button
                        className="primary"
                        onClick={() =>
                          run(async () => {
                            const r = await api<{ id: string }>(
                              "/problems/" + selected.id + "/official-cases",
                              "POST",
                            );
                            await openCase(r.id);
                            refresh();
                          })
                        }
                      >
                        Utwórz projekt sprawy <ArrowRight size={16} />
                      </button>
                    ) : (
                      <small>
                        Utworzenie pisma wymaga roli urzędnika lub kierownika.
                      </small>
                    )}
                  </section>
                ) : (
                  <section className="panel">
                    <div className="split">
                      <h2>Problemy w zakresie</h2>
                      <button
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await api("/problems/recompute" + q, "POST");
                            refresh();
                          })
                        }
                      >
                        Przelicz problemy
                      </button>
                    </div>
                    {problems.map((p) => (
                      <button
                        className="row"
                        key={p.id}
                        onClick={() => openProblem(p)}
                      >
                        <span className="tile">
                          <BookOpen size={18} />
                        </span>
                        <span className="grow">
                          <strong>{p.label}</strong>
                          <small>
                            {p.case_count} z {p.denominator} przypadków SOR
                          </small>
                        </span>
                        <ChevronRight size={17} />
                      </button>
                    ))}
                    {!problems.length && (
                      <p>Brak przeliczonych problemów w tym zakresie.</p>
                    )}
                    {counts[0] > more && (
                      <button onClick={() => setMore(more + 50)}>
                        Pokaż więcej
                      </button>
                    )}
                  </section>
                ))}
              {tab === "cases" &&
                (caseData ? (
                  <CaseFile
                    key={caseData.id + ":" + caseData.version}
                    data={caseData}
                    api={api}
                    run={run}
                    token={token}
                    writable={writable}
                    close={() => {
                      setCaseData(null);
                      refresh();
                    }}
                    refresh={async () => {
                      await openCase(caseData.id);
                      refresh();
                    }}
                  />
                ) : (
                  <section className="panel">
                    <div className="split">
                      <h2>Kolejka spraw</h2>
                      <select
                        aria-label="Status sprawy"
                        value={status}
                        onChange={(e) => setStatus(e.target.value)}
                      >
                        <option value="">Wszystkie statusy</option>
                        {[
                          "draft",
                          "in_review",
                          "approved",
                          "exported",
                          "submitted",
                          "in_progress",
                          "resolved",
                          "evaluated",
                          "rejected",
                          "reopened",
                        ].map((s) => (
                          <option key={s} value={s}>
                            {label(s)}
                          </option>
                        ))}
                      </select>
                    </div>
                    {queue}
                    {counts[1] > more && (
                      <button onClick={() => setMore(more + 50)}>
                        Pokaż więcej
                      </button>
                    )}
                  </section>
                ))}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
