"use client";
import { useEffect, useState } from "react";
import { ArrowRight, MapPin } from "lucide-react";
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
import { label, type Api, type Summary } from "./api";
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
  problem_labels: Record<string, string>;
  categories: CityCategory[];
};

type CityCluster = {
  id: string;
  problem_code: string;
  report_count: number;
  support_sum: number | null;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  district: string | null;
  handler: string | null;
  sor_cases: unknown;
};

type CityReport = {
  id: string;
  reported_at: string | null;
  address: string | null;
  transport_reason: string | null;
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
  inboxCounts: { defect: number; request: number };
  onGoToMap: (focus?: { lat: number; lon: number; label: string; problem?: string }) => void;
  onGoToInbox: () => void;
}) {
  const [view, setView] = useState<"overview" | "filter">("overview");
  const [city, setCity] = useState<CitySummary | null>(null);
  const [clusters, setClusters] = useState<CityCluster[]>([]);
  const [activeCluster, setActiveCluster] = useState<CityCluster | null>(null);
  const [clusterReports, setClusterReports] = useState<CityReport[]>([]);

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
    const params = new URLSearchParams({ limit: "20" });
    if (ds) params.set("dataset_id", ds);
    api<{ items: CityCluster[] }>("/city/clusters?" + params.toString())
      .then((r) => active && setClusters(r.items))
      .catch(() => active && setClusters([]));
    return () => {
      active = false;
    };
  }, [api, ds]);

  function openCluster(c: CityCluster) {
    setActiveCluster(c);
    setClusterReports([]);
    api<{ items: CityReport[] }>(
      `/city/reports?cluster_id=${encodeURIComponent(c.id)}&limit=15&offset=0`,
    )
      .then((r) => setClusterReports(r.items))
      .catch(() => setClusterReports([]));
  }

  const labelOf = (code: string | null | undefined) =>
    code ? (city?.problem_labels[code] ?? label(code)) : "—";

  const breakdownData = breakdown.map((b) => ({
    name: label(b.key ?? "unknown") + (b.assertion ? ` · ${label(b.assertion)}` : ""),
    count: b.count,
    assertion: b.assertion,
  }));

  return (
    <div className="stageEnter">
      {/* Clean operational header */}
      <div className="stageHeader" style={{ marginBottom: 20, paddingBottom: 14 }}>
        <h1 className="stageHeadline" style={{ marginTop: 0 }}>
          Przegląd miasta
        </h1>
        <div className="segmented" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={view === "overview"}
            className={view === "overview" ? "segActive" : ""}
            onClick={() => setView("overview")}
          >
            Podsumowanie
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "filter"}
            className={view === "filter" ? "segActive" : ""}
            onClick={() => setView("filter")}
          >
            Filtr zgłoszeń ({fmt(city?.clusters)})
          </button>
        </div>
      </div>

      {/* 4 Clean Operational KPIs */}
      <div className="grid12" style={{ marginBottom: 18 }}>
        {[
          {
            label: "Zgłoszenia Smart City",
            val: fmt(city?.total),
            sub: `Ruch drogowy: ${fmt(city?.transport)}`,
          },
          {
            label: "Skupiska problemów",
            val: fmt(city?.clusters),
            sub: `Usunięto ${fmt(city?.duplicates)} duplikatów`,
          },
          {
            label: "Przypadki SOR",
            val: fmt(summary?.case_count),
            sub: `Potwierdzone urazy: ${fmt(summary?.confirmed_injury_case_count)}`,
            accent: "var(--clinical)",
          },
          {
            label: "Sprawy w skrzynce",
            val: fmt(inboxCounts.request + inboxCounts.defect),
            sub: `${inboxCounts.request} wniosków · ${inboxCounts.defect} usterek`,
            accent: "var(--cobalt)",
            onClick: onGoToInbox,
          },
        ].map((k) => (
          <div
            key={k.label}
            className="card col3"
            style={{
              padding: "18px 20px",
              cursor: k.onClick ? "pointer" : "default",
            }}
            onClick={k.onClick}
          >
            <div style={{ fontSize: "0.8rem", color: "var(--ink-secondary)", fontWeight: 600 }}>
              {k.label}
            </div>
            <div
              className="mono"
              style={{
                fontSize: "2rem",
                fontWeight: 600,
                letterSpacing: "-0.04em",
                marginTop: 6,
                color: k.accent ?? "var(--ink)",
              }}
            >
              {k.val}
            </div>
            <div style={{ fontSize: "0.76rem", color: "var(--ink-muted)", marginTop: 4 }}>
              {k.sub}
            </div>
          </div>
        ))}
      </div>

      {view === "overview" ? (
        <div className="grid12">
          {/* LEFT: 1 focused chart */}
          <section className="card col7">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
                marginBottom: 16,
                flexWrap: "wrap",
              }}
            >
              <h2 style={{ fontSize: "1.05rem", fontWeight: 700 }}>
                Struktura zdarzeń SOR
              </h2>
              <div className="segmented">
                {[
                  ["vehicle", "Pojazd"],
                  ["injury", "Urazy"],
                  ["mechanism", "Mechanizm"],
                  ["age_band", "Wiek"],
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

            <div style={{ width: "100%", height: 270 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={breakdownData}
                  layout="vertical"
                  margin={{ top: 0, right: 20, left: 6, bottom: 0 }}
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
                    width={155}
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
                    formatter={(v) => [`${v} przypadków`, "Liczba"]}
                  />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]} barSize={22}>
                    {breakdownData.map((d, idx) => (
                      <Cell
                        key={d.name}
                        fill={
                          d.assertion === "excluded"
                            ? "#c8c4b8"
                            : d.assertion === "suspected"
                              ? "#c2740a"
                              : group === "injury"
                                ? "#5e35d1"
                                : idx === 0
                                  ? "#174787"
                                  : "#4775b3"
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* RIGHT: Priority hotspots list */}
          <section className="card col5" style={{ display: "flex", flexDirection: "column" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, marginBottom: 14 }}>
              Najpilniejsze punkty
            </h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
              {clusters.slice(0, 4).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="queueCard"
                  style={{ padding: "12px 14px" }}
                  onClick={() =>
                    c.latitude && c.longitude
                      ? onGoToMap({
                          lat: c.latitude,
                          lon: c.longitude,
                          label: c.address ?? "Skupisko",
                          problem: c.problem_code,
                        })
                      : openCluster(c)
                  }
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <strong style={{ fontSize: "0.88rem" }}>{c.address}</strong>
                    <div style={{ display: "flex", gap: 6 }}>
                      <span className="pill pillAmber mono">{fmt(c.report_count)}</span>
                      {sorCount(c.sor_cases) > 0 && (
                        <span className="pill pillVermilion mono">{sorCount(c.sor_cases)} SOR</span>
                      )}
                    </div>
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "var(--ink-muted)" }}>
                    {labelOf(c.problem_code)} · {c.district}
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : (
        /* Clean Filter & Clusters view */
        <div style={{ display: "grid", gap: 16 }}>
          <section className="card">
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, marginBottom: 12 }}>
              Kwalifikacja zgłoszeń Smart City
            </h2>
            <table className="dataTable">
              <thead>
                <tr>
                  <th>Kategoria</th>
                  <th>Decyzja</th>
                  <th>Liczba</th>
                  <th>Powód</th>
                </tr>
              </thead>
              <tbody>
                {(city?.categories ?? []).map((c, i) => (
                  <tr key={i}>
                    <td>
                      <strong>{c.category}</strong>
                      {c.subcategory && (
                        <span style={{ color: "var(--ink-muted)" }}> / {c.subcategory}</span>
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
                            : "inne"}
                      </span>
                    </td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {fmt(c.count)}
                    </td>
                    <td style={{ color: "var(--ink-secondary)", fontSize: "0.82rem" }}>
                      {c.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="card">
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, marginBottom: 12 }}>
              Skupiska zgłoszeń
            </h2>
            <table className="dataTable">
              <thead>
                <tr>
                  <th>Miejsce</th>
                  <th>Problem</th>
                  <th>Zgłoszenia</th>
                  <th>SOR</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {clusters.slice(0, 10).map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.address}</strong>
                      <div style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>
                        {c.district}
                      </div>
                    </td>
                    <td>{labelOf(c.problem_code)}</td>
                    <td className="mono" style={{ fontWeight: 600 }}>{fmt(c.report_count)}</td>
                    <td className="mono">{sorCount(c.sor_cases)}</td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button type="button" className="btn btnSm" onClick={() => openCluster(c)}>
                          Szczegóły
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
          </section>
        </div>
      )}

      {/* Simple clean footer progression */}
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 22 }}>
        <button type="button" className="btn btnPrimary" onClick={() => onGoToMap()}>
          Dalej: 02 Mapa <ArrowRight size={15} />
        </button>
      </div>

      <Modal
        open={Boolean(activeCluster)}
        wide
        title={activeCluster?.address ?? "Skupisko"}
        onClose={() => setActiveCluster(null)}
        footer={
          <button type="button" className="btn" onClick={() => setActiveCluster(null)}>
            Zamknij
          </button>
        }
      >
        <table className="dataTable">
          <thead>
            <tr>
              <th>Data</th>
              <th>Uzasadnienie filtra</th>
              <th>Deduplikacja</th>
            </tr>
          </thead>
          <tbody>
            {clusterReports.map((r) => (
              <tr key={r.id}>
                <td className="mono" style={{ fontSize: "0.78rem" }}>{fmtDate(r.reported_at)}</td>
                <td style={{ fontSize: "0.82rem" }}>{r.transport_reason}</td>
                <td style={{ fontSize: "0.82rem", color: "var(--ink-secondary)" }}>
                  {r.duplicate_reason ?? "Unikalne"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Modal>
    </div>
  );
}
