"use client";
import { useEffect, useMemo, useState } from "react";
import { MapPin, Sparkles, TrendingDown } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Api } from "./api";

type ChangeRow = {
  id: string;
  type: string;
  title: string;
  street: string;
  latitude: number;
  longitude: number;
  started: string;
  finished: string;
  street_type: string | null;
  eligible: boolean;
  window_months: number | null;
  verdict: string;
  reason: string | null;
  before?: number;
  after?: number;
  expected_after?: number;
  effect_pct?: number;
  theta?: number;
  low?: number;
  high?: number;
  before_period?: string;
  after_period?: string;
};

type SeriesPoint = {
  month: string;
  phase: "przed" | "budowa" | "po";
  site: number;
  comparison: number;
};

type ChangeDetail = ChangeRow & {
  series: SeriesPoint[];
};

type LibraryItem = {
  action: string;
  title: string;
  street_type: string;
  street_label: string;
  basis: string;
  local_changes: number;
  local_before_events: number;
  prior: {
    cmf: number;
    source?: string;
    outcome?: string;
    country?: string;
    verified?: boolean;
  } | null;
  result: {
    cmf: number;
    low: number;
    high: number;
    local_weight: number;
  } | null;
  stars: number;
};

const verdictRank: Record<string, number> = {
  pomogło: 0,
  pogorszyło: 1,
  "brak pewnego efektu": 2,
  "za mało zdarzeń": 3,
  "nie do oceny": 4,
};

const fmtPct = (v: number | undefined | null) => {
  if (v == null || !Number.isFinite(v)) return "—";
  return v > 0 ? `+${v}%` : `${v}%`;
};

export function EffectsLab({
  api,
  onFocusMap,
}: {
  api: Api;
  onFocusMap?: (t: { lat: number; lon: number; label: string; problem?: string }) => void;
}) {
  const [changes, setChanges] = useState<ChangeRow[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<ChangeDetail | null>(null);
  const [method, setMethod] = useState("");

  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [simAction, setSimAction] = useState("CYCLEWAY_NEW");
  const [simStreet, setSimStreet] = useState("zbiorcza");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      api<{ items: ChangeRow[]; method?: string }>("/effects/changes").catch(() => ({
        items: [] as ChangeRow[],
        method: "",
      })),
      api<{ items: LibraryItem[] }>("/effects/library").catch(() => ({
        items: [] as LibraryItem[],
      })),
    ]).then(([ch, lib]) => {
      if (!active) return;
      const sorted = [...ch.items].sort((a, b) => {
        const ra = verdictRank[a.verdict] ?? 9;
        const rb = verdictRank[b.verdict] ?? 9;
        if (ra !== rb) return ra - rb;
        return (b.before ?? 0) - (a.before ?? 0);
      });
      setChanges(sorted);
      setMethod(ch.method ?? "");
      if (sorted[0]) setSelectedId((prev) => prev || sorted[0].id);
      setLibrary(lib.items);
      if (lib.items.length > 0 && !lib.items.some((x) => x.action === "CYCLEWAY_NEW")) {
        setSimAction(lib.items[0].action);
        setSimStreet(lib.items[0].street_type);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [api]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    api<ChangeDetail>(`/effects/changes/${encodeURIComponent(selectedId)}`)
      .then((d) => active && setDetail(d))
      .catch(() => active && setDetail(null));
    return () => {
      active = false;
    };
  }, [api, selectedId]);

  // Normalize comparison series to match site's pre-investment mean so both curves share Y axis cleanly
  const chartData = useMemo(() => {
    const series = detail?.series ?? [];
    if (!series.length) return [];
    const pre = series.filter((s) => s.phase === "przed");
    const preSiteAvg =
      pre.reduce((acc, p) => acc + p.site, 0) / Math.max(1, pre.length);
    const preCompAvg =
      pre.reduce((acc, p) => acc + p.comparison, 0) / Math.max(1, pre.length);
    const ratio = preCompAvg > 0 ? preSiteAvg / preCompAvg : 0;

    return series.map((s) => ({
      month: s.month,
      phase: s.phase,
      site: s.site,
      comparison: Number((s.comparison * ratio).toFixed(1)),
    }));
  }, [detail]);

  const firstBuildMonth = chartData.find((p) => p.phase === "budowa")?.month;
  const firstAfterMonth = chartData.find((p) => p.phase === "po")?.month;
  const lastMonth = chartData[chartData.length - 1]?.month;

  // Unique simulator actions from library
  const uniqueActions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of library) {
      if (!map.has(item.action)) map.set(item.action, item.title);
    }
    return Array.from(map.entries()).map(([code, title]) => ({ code, title }));
  }, [library]);

  const streetsForAction = useMemo(
    () => library.filter((x) => x.action === simAction),
    [library, simAction],
  );

  const activeSim =
    streetsForAction.find((x) => x.street_type === simStreet) ??
    streetsForAction[0] ??
    null;

  const simPct = activeSim?.result
    ? Math.round((activeSim.result.cmf - 1) * 100)
    : null;
  const simLowPct = activeSim?.result
    ? Math.round((activeSim.result.low - 1) * 100)
    : null;
  const simHighPct = activeSim?.result
    ? Math.round((activeSim.result.high - 1) * 100)
    : null;

  if (loading) {
    return (
      <div style={{ padding: 24, color: "#5f7488", fontSize: "0.84rem" }}>
        Wczytywanie laboratorium zmian i biblioteki efektów…
      </div>
    );
  }

  return (
    <div style={{ padding: 18, display: "grid", gap: 18 }}>
      {/* Header + demo badge */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        <div>
          <h2 style={{ fontSize: "1.06rem", fontWeight: 700 }}>
            Analiza skuteczności inwestycji
          </h2>
          <div style={{ fontSize: "0.75rem", color: "#5f7488", marginTop: 2 }}>
            Ocena przed / po z grupą porównawczą (metoda Hauera)
          </div>
        </div>
        <span className="v2Tag" style={{ background: "#fff4eb", borderColor: "#f3cdb0", color: "#9a4b14" }}>
          Rejestr syntetyczny
        </span>
      </div>

      {/* Investment selector */}
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <select
          aria-label="Wybierz inwestycję"
          value={selectedId}
          style={{ flex: 1, height: 34, fontSize: "0.82rem", fontWeight: 600 }}
          onChange={(e) => {
            const id = e.target.value;
            setSelectedId(id);
            const found = changes.find((c) => c.id === id);
            if (found && onFocusMap) {
              onFocusMap({
                lat: found.latitude,
                lon: found.longitude,
                label: `${found.street} · ${found.title}`,
                problem: "DZIURA",
              });
            }
          }}
        >
          {changes.slice(0, 60).map((c) => (
            <option key={c.id} value={c.id}>
              {c.street} — {c.title} ({c.verdict}
              {c.effect_pct != null ? `, ${fmtPct(c.effect_pct)}` : ""})
            </option>
          ))}
        </select>
        {detail && onFocusMap && (
          <button
            type="button"
            className="v2Btn"
            title="Pokaż inwestycję na mapie"
            onClick={() =>
              onFocusMap({
                lat: detail.latitude,
                lon: detail.longitude,
                label: `${detail.street} · ${detail.title}`,
                problem: "DZIURA",
              })
            }
          >
            <MapPin size={13} /> Mapa
          </button>
        )}
      </div>

      {/* 4 Crisp Smart City KPI cells */}
      {detail && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            border: "1px solid var(--pzn-border)",
            borderRadius: 4,
            overflow: "hidden",
          }}
        >
          <div style={{ padding: "12px 14px", borderRight: "1px solid var(--pzn-border)", borderBottom: "1px solid var(--pzn-border)" }}>
            <div style={{ fontSize: "0.73rem", color: "#5f7488" }}>Zdarzenia przed inwestycją</div>
            <div className="mono" style={{ fontSize: "1.55rem", fontWeight: 700, marginTop: 4 }}>
              {detail.before ?? "—"}
            </div>
            <div style={{ fontSize: "0.7rem", color: "#6b7f94" }}>
              {detail.before_period ?? `okno ${detail.window_months ?? "—"} mies.`}
            </div>
          </div>
          <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--pzn-border)" }}>
            <div style={{ fontSize: "0.73rem", color: "#5f7488" }}>Zdarzenia po inwestycji</div>
            <div
              className="mono"
              style={{
                fontSize: "1.55rem",
                fontWeight: 700,
                marginTop: 4,
                color:
                  detail.verdict === "pomogło"
                    ? "var(--pzn-green)"
                    : detail.verdict === "pogorszyło"
                      ? "var(--pzn-red)"
                      : "var(--pzn-navy)",
              }}
            >
              {detail.after ?? "—"}
            </div>
            <div style={{ fontSize: "0.7rem", color: "#6b7f94" }}>
              oczekiwano: {detail.expected_after ?? "—"}
            </div>
          </div>
          <div style={{ padding: "12px 14px", borderRight: "1px solid var(--pzn-border)" }}>
            <div style={{ fontSize: "0.73rem", color: "#5f7488" }}>Obserwowana zmiana</div>
            <div
              className="mono"
              style={{
                fontSize: "1.55rem",
                fontWeight: 700,
                marginTop: 4,
                color:
                  (detail.effect_pct ?? 0) < 0
                    ? "var(--pzn-green)"
                    : (detail.effect_pct ?? 0) > 0
                      ? "var(--pzn-red)"
                      : "var(--pzn-navy)",
              }}
            >
              {fmtPct(detail.effect_pct)}
            </div>
            <div style={{ fontSize: "0.7rem", color: "#6b7f94" }}>werdykt: {detail.verdict}</div>
          </div>
          <div style={{ padding: "12px 14px" }}>
            <div style={{ fontSize: "0.73rem", color: "#5f7488" }}>Realizacja</div>
            <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700, marginTop: 4 }}>
              {detail.finished?.slice(0, 4) ?? "—"}
            </div>
            <div className="mono" style={{ fontSize: "0.7rem", color: "#6b7f94" }}>
              {detail.started} → {detail.finished}
            </div>
          </div>
        </div>
      )}

      {/* Before / After Chart with Comparison Group */}
      {chartData.length > 0 && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 6 }}>
            <strong style={{ fontSize: "0.86rem" }}>Zmiana liczby zgłoszeń w czasie</strong>
            <div style={{ display: "flex", gap: 12, fontSize: "0.72rem", color: "#4f6478" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span style={{ width: 12, height: 2.5, background: "#005ca9", display: "inline-block" }} />
                Obszar inwestycji
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span style={{ width: 12, borderTop: "2px dashed #94a3b8", display: "inline-block" }} />
                Grupa porównawcza
              </span>
            </div>
          </div>

          <div style={{ width: "100%", height: 195 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 14, right: 12, left: -22, bottom: 0 }}>
                <CartesianGrid strokeDasharray="2 2" stroke="#d7e1ea" vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fontSize: 10, fill: "#5f7488", fontFamily: "var(--font-mono)" }}
                  axisLine={{ stroke: "#d7e1ea" }}
                  tickLine={false}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tick={{ fontSize: 10, fill: "#5f7488", fontFamily: "var(--font-mono)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{ background: "#0f253c", border: 0, color: "#fff", fontSize: 11 }}
                  formatter={(v, name) => [
                    v,
                    name === "site" ? "Obszar inwestycji" : "Grupa porównawcza (skal.)",
                  ]}
                />
                {firstAfterMonth && lastMonth && (
                  <ReferenceArea
                    x1={firstAfterMonth}
                    x2={lastMonth}
                    fill="#1b7f4b"
                    fillOpacity={0.07}
                  />
                )}
                {firstBuildMonth && (
                  <ReferenceLine
                    x={firstBuildMonth}
                    stroke="#d97706"
                    strokeDasharray="4 3"
                    strokeWidth={1.6}
                    label={{
                      value: "Inwestycja",
                      position: "top",
                      fill: "#b45309",
                      fontSize: 10,
                      fontWeight: 600,
                    }}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="comparison"
                  stroke="#94a3b8"
                  strokeWidth={1.8}
                  strokeDasharray="4 4"
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="site"
                  stroke="#005ca9"
                  strokeWidth={2.6}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          {detail?.reason && (
            <div style={{ fontSize: "0.75rem", color: "#4f6478", marginTop: 6 }}>
              {detail.reason}
            </div>
          )}
        </div>
      )}

      {/* Symulator kolejnej inwestycji (oparty na prawdziwym /effects/library!) */}
      <div style={{ borderTop: "2px solid var(--pzn-blue)", paddingTop: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <div>
            <strong style={{ fontSize: "0.95rem", display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Sparkles size={14} color="var(--pzn-blue)" /> Symulator kolejnej inwestycji
            </strong>
            <div style={{ fontSize: "0.74rem", color: "#5f7488" }}>
              Wybierz planowane działanie i typ ulicy
            </div>
          </div>
          {streetsForAction.length > 1 && (
            <div style={{ display: "flex", gap: 4 }}>
              {streetsForAction.map((st) => (
                <button
                  key={st.street_type}
                  type="button"
                  className={`v2Btn ${
                    (activeSim?.street_type ?? "") === st.street_type ? "v2BtnSolid" : ""
                  }`}
                  style={{ height: 26, padding: "0 8px", fontSize: "0.72rem" }}
                  onClick={() => setSimStreet(st.street_type)}
                >
                  {st.street_type}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: "grid", gap: 6 }}>
          {uniqueActions.slice(0, 6).map((act) => {
            const checked = simAction === act.code;
            return (
              <label
                key={act.code}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "9px 11px",
                  borderRadius: 4,
                  border: checked ? "1.5px solid var(--pzn-blue)" : "1px solid var(--pzn-border)",
                  background: checked ? "var(--pzn-blue-soft)" : "#ffffff",
                  cursor: "pointer",
                  fontSize: "0.82rem",
                  fontWeight: checked ? 650 : 500,
                }}
              >
                <input
                  type="radio"
                  name="sim-action"
                  checked={checked}
                  onChange={() => setSimAction(act.code)}
                  style={{ accentColor: "var(--pzn-blue)" }}
                />
                <span>{act.title}</span>
              </label>
            );
          })}
        </div>

        {activeSim && (
          <div
            style={{
              marginTop: 12,
              padding: "14px 16px",
              borderRadius: 4,
              border: "1px solid var(--pzn-border)",
              background: "var(--pzn-bg)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: "0.76rem", color: "#4f6478" }}>
                Hipotetyczny scenariusz redukcji zdarzeń ({activeSim.street_label})
              </span>
              <span className="v2Tag">baza: {activeSim.basis}</span>
            </div>

            <div
              className="mono"
              style={{
                fontSize: "1.8rem",
                fontWeight: 700,
                color: simPct != null && simPct < 0 ? "var(--pzn-green)" : "var(--pzn-navy)",
                marginTop: 6,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <TrendingDown size={22} />
              {simPct != null ? fmtPct(simPct) : "brak danych CMF"}
              {simLowPct != null && simHighPct != null && (
                <span style={{ fontSize: "0.76rem", fontWeight: 500, color: "#5f7488" }}>
                  (95% CI: {fmtPct(simLowPct)} do {fmtPct(simHighPct)})
                </span>
              )}
            </div>

            <div style={{ fontSize: "0.74rem", color: "#5f7488", marginTop: 6, lineHeight: 1.45 }}>
              {activeSim.prior?.source && (
                <div>
                  <strong>Źródło badań:</strong> {activeSim.prior.source}
                  {activeSim.local_changes > 0
                    ? ` + ${activeSim.local_changes} ocen lokalnych w Poznaniu`
                    : ""}
                  .
                </div>
              )}
              <div>
                Ilustracyjny parametr symulacji (CMF), nie zwalidowana prognoza dla konkretnego
                skrzyżowania.
              </div>
            </div>
          </div>
        )}

        {method && (
          <details style={{ marginTop: 12, fontSize: "0.75rem", color: "#5f7488" }}>
            <summary style={{ fontWeight: 600 }}>Metodologia oceny przed / po</summary>
            <p style={{ marginTop: 6, lineHeight: 1.5 }}>{method}</p>
          </details>
        )}
      </div>
    </div>
  );
}
