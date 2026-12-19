"use client";
import { useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  Database,
  ExternalLink,
  Filter,
  Layers,
  MapPin,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { label, type Api, type Problem, type Summary } from "./api";
import { Modal } from "./ui/Modal";

type Breakdown = { key: string; count: number; assertion?: string };

type CityCategory = {
  category: string | null;
  subcategory: string | null;
  transport: "transport" | "other" | "uncertain";
  problem_code: string | null;
  reason: string | null;
  count: number;
};

type CitySummary = {
  total: number;
  transport: number;
  other: number;
  uncertain: number;
  duplicates: number;
  clusters: number;
  first_at: string | null;
  last_at: string | null;
  rules: { ruleset: string; duplicate: string; cluster: string; link: string };
  problem_labels: Record<string, string>;
  categories: CityCategory[];
  problems: {
    problem_code: string;
    problem_type: string | null;
    count: number;
    unique_count: number;
    clusters: number;
  }[];
  sources: {
    name: string;
    url: string;
    portal: string | null;
    license: string | null;
    fetched_at: string | null;
    rows_read: number;
    rows_imported: number;
    ruleset_version: string | null;
  }[];
};

type CityCluster = {
  id: string;
  problem_code: string;
  report_count: number;
  support_sum: number | null;
  first_at: string | null;
  last_at: string | null;
  latitude: number | null;
  longitude: number | null;
  radius_m: number | null;
  address: string | null;
  district: string | null;
  handler: string | null;
  sor_cases: unknown;
};

type CityReport = {
  id: string;
  reported_at: string | null;
  address: string | null;
  status: string | null;
  support: number | null;
  transport: string | null;
  transport_reason: string | null;
  problem_code: string | null;
  problem_reason: string | null;
  duplicate_reason: string | null;
};

const fmt = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pl-PL");

const fmtDate = (s: string | null | undefined) => {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime())
    ? s
    : d.toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" });
};

const sorCount = (v: unknown) =>
  Array.isArray(v) ? v.length : typeof v === "number" ? v : 0;

export function StageSignals({
  api,
  ds,
  summary,
  breakdown,
  group,
  onGroupChange,
  problems,
  inboxCounts,
  onGoToMap,
  onGoToInbox,
}: {
  api: Api;
  ds: string;
  summary: Summary | null;
  breakdown: Breakdown[];
  group: string;
  onGroupChange: (g: string) => void;
  problems: Problem[];
  inboxCounts: { defect: number; request: number };
  onGoToMap: (focus?: { lat: number; lon: number; label: string; problem?: string }) => void;
  onGoToInbox: () => void;
}) {
  const [view, setView] = useState<"overview" | "filter">("overview");
  const [city, setCity] = useState<CitySummary | null>(null);
  const [clusters, setClusters] = useState<CityCluster[]>([]);
  const [problemFilter, setProblemFilter] = useState("");
  const [activeCluster, setActiveCluster] = useState<CityCluster | null>(null);
  const [clusterReports, setClusterReports] = useState<CityReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);

  useEffect(() => {
    let active = true;
    api<CitySummary>("/city/reports/summary")
      .then((s) => active && setCity(s))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ limit: "30" });
    if (problemFilter) params.set("problem", problemFilter);
    if (ds) params.set("dataset_id", ds);
    api<{ items: CityCluster[] }>("/city/clusters?" + params.toString())
      .then((r) => active && setClusters(r.items))
      .catch(() => active && setClusters([]));
    return () => {
      active = false;
    };
  }, [api, ds, problemFilter]);

  function inspectCluster(c: CityCluster) {
    setActiveCluster(c);
    setClusterReports([]);
    setLoadingReports(true);
    api<{ items: CityReport[] }>(
      `/city/reports?cluster_id=${encodeURIComponent(c.id)}&limit=20&offset=0`,
    )
      .then((r) => setClusterReports(r.items))
      .catch(() => setClusterReports([]))
      .finally(() => setLoadingReports(false));
  }

  const uniqueTransport = city ? Math.max(0, city.transport - city.duplicates) : 0;
  const totalDecisions = inboxCounts.defect + inboxCounts.request;
  const labelOf = (code: string | null | undefined) =>
    code ? (city?.problem_labels[code] ?? label(code)) : "—";

  const breakdownChartData = breakdown.map((b) => ({
    name:
      label(b.key ?? "unknown") +
      (b.assertion ? ` · ${label(b.assertion)}` : ""),
    count: b.count,
    assertion: b.assertion,
  }));

  const filterBarData = city
    ? [
        { name: "Transportowe (BRD)", value: city.transport, color: "#174787" },
        { name: "Porządkowe / inne", value: city.other, color: "#c8c4b8" },
        { name: "Niepewne (do kontroli)", value: city.uncertain, color: "#c2740a" },
      ]
    : [];

  return (
    <div className="stageEnter">
      <div className="stageHeader">
        <div>
          <div className="eyebrow eyebrowCobalt">
            ETAP 01 / 05 · SYGNAŁY I REDUKCJA SZUMU · POZNAŃ
          </div>
          <h1 className="stageHeadline">
            Od {fmt(city?.total ?? 124819)} sygnałów do {fmt(totalDecisions || 126)} uzasadnionych decyzji
          </h1>
          <p className="stageLead">
            Łączymy otwarte zgłoszenia Smart City Poznań (2019–2026) z zanonimizowanym obrazem
            urazów z SOR. Zamiast chaosu pojedynczych maili, urzędnik dostaje przefiltrowane
            skupiska z jawnym uzasadnieniem każdej reguły.
          </p>
        </div>

        <div className="segmented" role="tablist" aria-label="Widok etapu 01">
          <button
            type="button"
            role="tab"
            aria-selected={view === "overview"}
            className={view === "overview" ? "segActive" : ""}
            onClick={() => setView("overview")}
          >
            <Layers size={15} /> Obraz miasta i SOR
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "filter"}
            className={view === "filter" ? "segActive" : ""}
            onClick={() => setView("filter")}
          >
            <Filter size={15} /> Filtr transportowy i skupiska
          </button>
        </div>
      </div>

      {/* NOISE REDUCTION FUNNEL — Always visible as the stage anchor */}
      <section className="card" style={{ marginBottom: 18 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <div className="eyebrow">MIASTO W LICZBACH · LEJEK DECYZYJNY</div>
            <h2 style={{ fontSize: "1.08rem", fontWeight: 700, marginTop: 4 }}>
              Jak system odsiewa 99,9% szumu, zanim sprawa trafi na biurko urzędnika
            </h2>
          </div>
          <span className="pill pillNeutral mono">
            Smart City ({fmtDate(city?.first_at)} – {fmtDate(city?.last_at)})
          </span>
        </div>

        <div className="funnelTrack">
          {[
            {
              step: "01 · SUROWE SYGNAŁY",
              val: fmt(city?.total),
              sub: "Wszystkie zgłoszenia Smart City Poznań",
              pct: 100,
              color: "#757c8a",
              hero: false,
            },
            {
              step: "02 · FILTR BRD",
              val: fmt(city?.transport),
              sub: "Wyłącznie zdarzenia transportowe",
              pct: city ? Math.round((city.transport / Math.max(1, city.total)) * 100) : 71,
              color: "#174787",
              hero: false,
            },
            {
              step: "03 · PO DEDUPLIKACJI",
              val: fmt(uniqueTransport),
              sub: `Odfiltrowano ${fmt(city?.duplicates)} duplikatów (30 m / 14 dni)`,
              pct: city ? Math.round((uniqueTransport / Math.max(1, city.total)) * 100) : 42,
              color: "#c2740a",
              hero: false,
            },
            {
              step: "04 · SKUPISKA DBSCAN",
              val: fmt(city?.clusters),
              sub: "Powtarzalne punkty (promień 20 m, ≥10 zgłoszeń)",
              pct: 18,
              color: "#c8342a",
              hero: false,
            },
            {
              step: "05 · SKRZYNKA DECYZJI",
              val: fmt(totalDecisions || 126),
              sub: `${inboxCounts.defect} usterek (zbiorczo) · ${inboxCounts.request} wniosków`,
              pct: 100,
              color: "#34d399",
              hero: true,
            },
          ].map((s) => (
            <div
              key={s.step}
              className={`funnelStep ${s.hero ? "funnelStepHero" : ""}`}
              style={{ cursor: s.hero ? "pointer" : "default" }}
              onClick={s.hero ? onGoToInbox : undefined}
            >
              <div
                className="mono"
                style={{
                  fontSize: "0.66rem",
                  letterSpacing: "0.09em",
                  color: s.hero ? "#a5f3d0" : "var(--ink-muted)",
                }}
              >
                {s.step}
              </div>
              <div className="funnelVal">{s.val}</div>
              <div className="funnelBarTrack">
                <div
                  className="funnelBarFill"
                  style={{ width: `${s.pct}%`, background: s.color }}
                />
              </div>
              <div
                style={{
                  fontSize: "0.75rem",
                  lineHeight: 1.35,
                  color: s.hero ? "#d1d5db" : "var(--ink-secondary)",
                }}
              >
                {s.sub}
              </div>
            </div>
          ))}
        </div>
      </section>

      {view === "overview" ? (
        <div className="grid12">
          {/* LEFT: Clinical SOR Breakdown Chart (For Medical Doctor & Officials) */}
          <section className="card col7">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
                flexWrap: "wrap",
                marginBottom: 14,
              }}
            >
              <div>
                <div className="eyebrow eyebrowClinical">
                  <Activity size={13} /> OBRAZ KLINICZNY SOR · AGREGAT BEZ PII
                </div>
                <h2 style={{ fontSize: "1.12rem", fontWeight: 700, marginTop: 4 }}>
                  Rozkład przypadków urazowych w aktywnym zbiorze
                </h2>
              </div>
              <div className="segmented">
                {[
                  ["vehicle", "Pojazd"],
                  ["injury", "Urazy"],
                  ["mechanism", "Mechanizm"],
                  ["age_band", "Wiek"],
                  ["time", "Kwartały"],
                ].map(([v, n]) => (
                  <button
                    key={v}
                    type="button"
                    className={group === v ? "segActive" : ""}
                    onClick={() => onGroupChange(v)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ width: "100%", height: 280 }}>
              {breakdownChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={breakdownChartData}
                    layout="vertical"
                    margin={{ top: 4, right: 24, left: 10, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#ece9e0" horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 11, fill: "#757c8a", fontFamily: "var(--font-mono)" }}
                      axisLine={{ stroke: "#dfdcd3" }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={160}
                      tick={{ fontSize: 12, fill: "#11151c" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: "#f4f2ec" }}
                      contentStyle={{
                        background: "#11151c",
                        border: "none",
                        borderRadius: 8,
                        color: "#f4f2ec",
                        fontSize: 12,
                      }}
                      formatter={(value) => [`${value} przypadków`, "Liczba"]}
                    />
                    <Bar dataKey="count" radius={[0, 6, 6, 0]} barSize={22}>
                      {breakdownChartData.map((entry, idx) => (
                        <Cell
                          key={entry.name}
                          fill={
                            entry.assertion === "excluded"
                              ? "#c8c4b8"
                              : entry.assertion === "suspected"
                                ? "#c2740a"
                                : group === "injury"
                                  ? "#5e35d1"
                                  : idx === 0
                                    ? "#174787"
                                    : "#3b6cb0"
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <p style={{ color: "var(--ink-muted)", paddingTop: 40 }}>
                  Brak danych w wybranym zakresie filtrów.
                </p>
              )}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                gap: 10,
                marginTop: 14,
                paddingTop: 14,
                borderTop: "1px solid var(--rule)",
              }}
            >
              <div>
                <div className="eyebrow">Przypadki SOR</div>
                <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 600, marginTop: 2 }}>
                  {fmt(summary?.case_count)}
                </div>
              </div>
              <div>
                <div className="eyebrow">Potwierdzone urazy</div>
                <div
                  className="mono"
                  style={{ fontSize: "1.35rem", fontWeight: 600, marginTop: 2, color: "var(--clinical)" }}
                >
                  {fmt(summary?.confirmed_injury_case_count)}
                </div>
              </div>
              <div>
                <div className="eyebrow">Zweryfikowane miejsca</div>
                <div
                  className="mono"
                  style={{ fontSize: "1.35rem", fontWeight: 600, marginTop: 2, color: "var(--emerald)" }}
                >
                  {fmt(summary?.confirmed_location_count)}
                </div>
              </div>
            </div>
          </section>

          {/* RIGHT: Editorial Priority Focus + Top Hotspots */}
          <div className="col5" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <section className="cardObsidian">
              <div className="eyebrow" style={{ color: "#93c5fd" }}>
                <Sparkles size={13} /> DOMINUJĄCY SYGNAŁ W POZNANIU
              </div>
              <h2
                className="serif"
                style={{ fontSize: "1.95rem", lineHeight: 1.1, marginTop: 10, color: "#ffffff" }}
              >
                {summary?.top_problem?.label ?? "Pojazdy na chodnikach i kolizje przy torowiskach"}
              </h2>
              <p style={{ marginTop: 10, fontSize: "0.86rem", lineHeight: 1.5 }}>
                {summary?.top_problem
                  ? `${fmt(summary.top_problem.case_count)} z ${fmt(summary.case_count)} przypadków SOR w tym zbiorze pokrywa się przestrzennie z wieloletnimi skupiskami Smart City.`
                  : "Zestawienie danych szpitalnych z mapą zgłoszeń mieszkańców wskazuje powtarzalne punkty krytyczne."}
              </p>

              <div style={{ display: "flex", gap: 10, marginTop: 18, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn"
                  style={{ background: "#ffffff", color: "#11151c", borderColor: "#ffffff" }}
                  onClick={() =>
                    onGoToMap({
                      lat: 52.4098,
                      lon: 16.9129,
                      label: "Most Teatralny / Roosevelta",
                      problem: "tram_tracks",
                    })
                  }
                >
                  <MapPin size={15} /> Zbadaj na mapie GIS
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{
                    background: "transparent",
                    color: "#f4f2ec",
                    borderColor: "#374151",
                  }}
                  onClick={onGoToInbox}
                >
                  Przejdź do decyzji <ArrowRight size={15} />
                </button>
              </div>
            </section>

            <section className="card">
              <div className="eyebrow">TOP SKUPISKA Z POWIĄZANIEM SOR</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
                {clusters.slice(0, 3).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="queueCard"
                    style={{ padding: "11px 13px" }}
                    onClick={() =>
                      c.latitude && c.longitude
                        ? onGoToMap({
                            lat: c.latitude,
                            lon: c.longitude,
                            label: c.address ?? "Skupisko",
                            problem: c.problem_code,
                          })
                        : inspectCluster(c)
                    }
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <strong style={{ fontSize: "0.86rem" }}>{c.address}</strong>
                      <div style={{ display: "flex", gap: 6 }}>
                        <span className="pill pillAmber mono">{fmt(c.report_count)} zgł.</span>
                        {sorCount(c.sor_cases) > 0 && (
                          <span className="pill pillVermilion mono">
                            {sorCount(c.sor_cases)} SOR
                          </span>
                        )}
                      </div>
                    </div>
                    <div style={{ fontSize: "0.76rem", color: "var(--ink-muted)" }}>
                      {labelOf(c.problem_code)} · {c.district}
                    </div>
                  </button>
                ))}
              </div>
              {problems.length > 0 && (
                <div style={{ marginTop: 12, fontSize: "0.75rem", color: "var(--ink-muted)" }}>
                  Katalog działań: <span className="mono">{problems[0].catalog_version}</span> ·
                  Strefa miejska otrzymuje wyłącznie zanonimizowane agregaty.
                </div>
              )}
            </section>
          </div>
        </div>
      ) : (
        /* SUB-VIEW B: Transparent Transport Filter + Clusters */
        <div className="grid12">
          <section className="card col8">
            <div className="eyebrow eyebrowCobalt">
              ALGORYTM, NIE CZARNA SKRZYNKA · REGUŁY {city?.sources[0]?.ruleset_version ?? "smartcity-1"}
            </div>
            <h2 style={{ fontSize: "1.15rem", fontWeight: 700, marginTop: 4, marginBottom: 14 }}>
              Filtr transportowy według kategorii — jawne uzasadnienie każdej decyzji
            </h2>

            {/* Proportion visual bar */}
            <div style={{ width: "100%", height: 110, marginBottom: 16 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={filterBarData}
                  layout="vertical"
                  margin={{ top: 0, right: 20, left: 10, bottom: 0 }}
                >
                  <XAxis type="number" hide />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={170}
                    tick={{ fontSize: 12, fill: "#11151c" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(v) => [fmt(Number(v)) + " zgłoszeń", "Liczba"]}
                    contentStyle={{
                      background: "#11151c",
                      border: "none",
                      borderRadius: 8,
                      color: "#f4f2ec",
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="value" radius={[0, 6, 6, 0]} barSize={18}>
                    {filterBarData.map((d) => (
                      <Cell key={d.name} fill={d.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div style={{ overflowX: "auto" }}>
              <table className="dataTable">
                <thead>
                  <tr>
                    <th>Kategoria / podkategoria</th>
                    <th>Decyzja</th>
                    <th>Liczba</th>
                    <th>Uzasadnienie reguły</th>
                  </tr>
                </thead>
                <tbody>
                  {(city?.categories ?? []).map((c, i) => (
                    <tr key={i}>
                      <td>
                        <strong>{c.category ?? "—"}</strong>
                        {c.subcategory && (
                          <div style={{ fontSize: "0.78rem", color: "var(--ink-muted)" }}>
                            {c.subcategory}
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`pill ${
                            c.transport === "transport"
                              ? "pillCobalt"
                              : c.transport === "uncertain"
                                ? "pillAmber"
                                : "pillNeutral"
                          }`}
                        >
                          {c.transport === "transport"
                            ? "transportowe"
                            : c.transport === "uncertain"
                              ? "niepewne"
                              : "nietransportowe"}
                        </span>
                      </td>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {fmt(c.count)}
                      </td>
                      <td style={{ color: "var(--ink-secondary)", fontSize: "0.82rem" }}>
                        {c.reason ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card col4" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="eyebrow">
              <Database size={13} /> PROWENIENCJA I ZASADY
            </div>
            {(city?.sources ?? []).map((s, i) => (
              <div key={i} className="cardFlat">
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    fontWeight: 700,
                    color: "var(--cobalt)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    textDecoration: "none",
                  }}
                >
                  {s.name} <ExternalLink size={13} />
                </a>
                <div
                  className="mono"
                  style={{ fontSize: "0.75rem", color: "var(--ink-secondary)", marginTop: 8, display: "grid", gap: 4 }}
                >
                  <div>Portal: {s.portal ?? "—"}</div>
                  <div>Licencja: {s.license ?? "—"}</div>
                  <div>Wiersze: {fmt(s.rows_imported)} / {fmt(s.rows_read)}</div>
                  <div>Wersja reguł: {s.ruleset_version ?? "smartcity-1"}</div>
                </div>
              </div>
            ))}
            <div style={{ fontSize: "0.82rem", color: "var(--ink-secondary)", display: "grid", gap: 8 }}>
              <div className="eyebrow">REGUŁY PRZESTRZENNE</div>
              <div>• {city?.rules.duplicate}</div>
              <div>• {city?.rules.cluster}</div>
              <div>• {city?.rules.link}</div>
            </div>
          </section>

          {/* Clusters Table */}
          <section className="card col12">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
                marginBottom: 14,
              }}
            >
              <div>
                <div className="eyebrow">SKUPISKA ZGŁOSZEŃ (DBSCAN 20 M)</div>
                <h2 style={{ fontSize: "1.12rem", fontWeight: 700, marginTop: 4 }}>
                  Kliknij skupisko, aby obejrzeć pojedyncze zgłoszenia i duplikaty
                </h2>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`btn btnSm ${problemFilter === "" ? "btnPrimary" : ""}`}
                  onClick={() => setProblemFilter("")}
                >
                  Wszystkie
                </button>
                {(city?.problems ?? []).map((p) => (
                  <button
                    key={p.problem_code}
                    type="button"
                    className={`btn btnSm ${problemFilter === p.problem_code ? "btnPrimary" : ""}`}
                    onClick={() => setProblemFilter(p.problem_code)}
                  >
                    {labelOf(p.problem_code)} ({p.clusters})
                  </button>
                ))}
              </div>
            </div>

            <div style={{ overflowX: "auto" }}>
              <table className="dataTable">
                <thead>
                  <tr>
                    <th>Problem</th>
                    <th>Adres / Osiedle</th>
                    <th>Zgłoszenia</th>
                    <th>Poparcie</th>
                    <th>SOR (100 m)</th>
                    <th>Dotychczasowy podmiot</th>
                    <th>Akcja</th>
                  </tr>
                </thead>
                <tbody>
                  {clusters.slice(0, 12).map((c) => (
                    <tr key={c.id}>
                      <td>
                        <button
                          type="button"
                          className="btnGhost btnSm"
                          style={{ padding: "2px 0", fontWeight: 700, color: "var(--cobalt)" }}
                          onClick={() => inspectCluster(c)}
                        >
                          {labelOf(c.problem_code)}
                        </button>
                      </td>
                      <td>
                        <strong>{c.address ?? "—"}</strong>
                        <div style={{ fontSize: "0.76rem", color: "var(--ink-muted)" }}>
                          {c.district ?? "—"}
                        </div>
                      </td>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {fmt(c.report_count)}
                      </td>
                      <td className="mono">{fmt(c.support_sum)}</td>
                      <td>
                        {sorCount(c.sor_cases) > 0 ? (
                          <span className="pill pillVermilion mono">
                            <ShieldAlert size={12} /> {sorCount(c.sor_cases)} SOR
                          </span>
                        ) : (
                          <span className="mono" style={{ color: "var(--ink-muted)" }}>
                            0
                          </span>
                        )}
                      </td>
                      <td style={{ fontSize: "0.82rem" }}>{c.handler ?? "—"}</td>
                      <td>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            type="button"
                            className="btn btnSm"
                            onClick={() => inspectCluster(c)}
                          >
                            Dowody
                          </button>
                          {c.latitude && c.longitude && (
                            <button
                              type="button"
                              className="btn btnSm btnCobalt"
                              onClick={() =>
                                onGoToMap({
                                  lat: c.latitude!,
                                  lon: c.longitude!,
                                  label: c.address ?? "Skupisko",
                                  problem: c.problem_code,
                                })
                              }
                            >
                              <MapPin size={13} /> Mapa
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Focused Modal for Cluster Reports */}
      <Modal
        open={Boolean(activeCluster)}
        wide
        kicker="DOWODY SKUPISKA · DEDUPLIKACJA I FILTR"
        title={
          activeCluster
            ? `${labelOf(activeCluster.problem_code)} — ${activeCluster.address ?? "Poznań"}`
            : ""
        }
        onClose={() => setActiveCluster(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setActiveCluster(null)}>
              Zamknij
            </button>
            {activeCluster?.latitude && activeCluster?.longitude && (
              <button
                type="button"
                className="btn btnPrimary"
                onClick={() => {
                  const c = activeCluster;
                  setActiveCluster(null);
                  onGoToMap({
                    lat: c.latitude!,
                    lon: c.longitude!,
                    label: c.address ?? "Skupisko",
                    problem: c.problem_code,
                  });
                }}
              >
                <MapPin size={15} /> Weryfikuj infrastrukturę na Mapie GIS
              </button>
            )}
          </>
        }
      >
        {loadingReports ? (
          <p style={{ color: "var(--ink-muted)" }}>Wczytywanie zgłoszeń skupiska…</p>
        ) : (
          <table className="dataTable">
            <thead>
              <tr>
                <th>Data</th>
                <th>Adres</th>
                <th>Uzasadnienie filtra</th>
                <th>Status deduplikacji</th>
              </tr>
            </thead>
            <tbody>
              {clusterReports.map((r) => (
                <tr key={r.id}>
                  <td className="mono" style={{ fontSize: "0.78rem", whiteSpace: "nowrap" }}>
                    {fmtDate(r.reported_at)}
                  </td>
                  <td>{r.address ?? "—"}</td>
                  <td style={{ fontSize: "0.8rem" }}>{r.transport_reason ?? "—"}</td>
                  <td style={{ fontSize: "0.8rem", color: "var(--ink-secondary)" }}>
                    {r.duplicate_reason ?? "Unikalne zgłoszenie"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Modal>

      {/* Guided A -> Z Progression Footer */}
      <div className="flowBar">
        <div className="flowBarMeta">
          <strong>Etap 01 gotowy · Następny krok: Weryfikacja na Mapie GIS</strong>
          <span>
            Sprawdź, jaka infrastruktura już istnieje w punktach krytycznych Poznania, zanim
            zaproponujesz inwestycję.
          </span>
        </div>
        <button
          type="button"
          className="btn"
          style={{ background: "#ffffff", color: "#11151c", borderColor: "#ffffff" }}
          onClick={() => onGoToMap()}
        >
          Przejdź do 02 · Mapa i Weryfikacja GIS <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
