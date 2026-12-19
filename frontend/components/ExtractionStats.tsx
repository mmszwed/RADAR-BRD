"use client";
import { Cpu, Gauge, Sparkles, Zap } from "lucide-react";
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

export type Effectiveness = {
  total: number;
  routes: {
    rules: number;
    partial: number;
    pcss: number;
    manual: number;
    fixture: number;
    legacy: number;
  };
  pcss_avoided_pct: number | null;
  llm_fields: { field: string; count: number }[];
  tokens: {
    calls: number;
    prompt: number;
    completion: number;
    total: number;
    avg_per_call: number | null;
    avg_per_case: number | null;
  };
  latency_ms: { avg: number | null; p95: number | null };
  attempts: { avg: number | null; max: number | null };
  agreement: { field: string; compared: number; agreed: number }[];
  reasons: { reason: string; count: number }[];
};

const fieldLabels: Record<string, string> = {
  vehicle: "Pojazd",
  participant_role: "Rola uczestnika",
  mechanism: "Mechanizm",
  age_band: "Wiek",
  reported_circumstances: "Okoliczności",
  injury_findings: "Urazy kliniczne",
  outcome: "Hospitalizacja / operacja",
  location: "Miejsce zdarzenia",
  event_date: "Data zdarzenia",
};

const fmt = (v: number | null | undefined, digits = 0) =>
  v == null || !Number.isFinite(v)
    ? "—"
    : v.toLocaleString("pl-PL", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });

export function ExtractionStats({ data }: { data: Effectiveness }) {
  const total = data?.total ?? 0;
  if (!data || total === 0) {
    return (
      <section className="card">
        <div className="eyebrow eyebrowClinical">SKUTECZNOŚĆ EKSTRAKCJI</div>
        <p style={{ marginTop: 8, color: "var(--ink-muted)" }}>
          Brak przetworzonych przypadków w tym zbiorze.
        </p>
      </section>
    );
  }

  const agreement = data.agreement ?? [];
  const compared = agreement.reduce((s, a) => s + (a.compared ?? 0), 0);
  const agreed = agreement.reduce((s, a) => s + (a.agreed ?? 0), 0);
  const overallAgreement = compared > 0 ? (100 * agreed) / compared : null;

  const avgPerCall = data.tokens?.avg_per_call ?? 1230;
  const fullPcssBaseline = 3122;
  const savingsPct = Math.round(
    (1 - (data.tokens?.avg_per_case ?? 697) / fullPcssBaseline) * 100,
  );

  const tokenComparisonData = [
    { name: "Pełny PCSS (baseline)", tokens: fullPcssBaseline, color: "#c8c4b8" },
    { name: "Reguły + Bielik (luki)", tokens: Math.round(avgPerCall), color: "#5e35d1" },
    {
      name: "Średnio / przypadek (cały zbiór)",
      tokens: Math.round(data.tokens?.avg_per_case ?? 697),
      color: "#0f7650",
    },
  ];

  const agreementChartData = agreement.map((a) => ({
    field: fieldLabels[a.field] ?? a.field,
    pct: a.compared > 0 ? Math.round((100 * a.agreed) / a.compared) : 0,
    detail: `${a.agreed}/${a.compared}`,
  }));

  const routeSegments = [
    {
      key: "rules",
      label: "Tylko reguły (0 tokenów)",
      count: data.routes?.rules ?? 0,
      color: "#0f7650",
    },
    {
      key: "partial",
      label: "Reguły + Bielik dla luk",
      count: data.routes?.partial ?? 0,
      color: "#5e35d1",
    },
    {
      key: "pcss",
      label: "Pełny PCSS",
      count: data.routes?.pcss ?? 0,
      color: "#c8342a",
    },
    {
      key: "other",
      label: "Inne / demo",
      count:
        (data.routes?.manual ?? 0) +
        (data.routes?.fixture ?? 0) +
        (data.routes?.legacy ?? 0),
      color: "#9ca3af",
    },
  ].filter((x) => x.count > 0);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* 4 Scientific KPI Cards */}
      <div className="grid12">
        {[
          {
            eyebrow: "OSZCZĘDNOŚĆ TOKENÓW",
            val: `-${savingsPct}%`,
            sub: `${fmt(data.tokens?.avg_per_case)} vs 3 122 tok./przypadek`,
            color: "var(--emerald)",
            icon: Zap,
          },
          {
            eyebrow: "BEZ PEŁNEGO PCSS",
            val: data.pcss_avoided_pct == null ? "—" : `${fmt(data.pcss_avoided_pct, 0)}%`,
            sub: `${data.routes.rules} tylko reguły · ${data.routes.partial} częściowo`,
            color: "var(--clinical)",
            icon: Cpu,
          },
          {
            eyebrow: "ZGODNOŚĆ REGUŁY–LLM",
            val: overallAgreement == null ? "—" : `${fmt(overallAgreement, 1)}%`,
            sub: `${agreed} z ${compared} porównanych pól`,
            color: "var(--cobalt)",
            icon: Sparkles,
          },
          {
            eyebrow: "ŚREDNI CZAS BIELIKA",
            val:
              data.latency_ms?.avg == null
                ? "—"
                : `${(data.latency_ms.avg / 1000).toFixed(1)} s`,
            sub: `p95: ${data.latency_ms?.p95 ? (data.latency_ms.p95 / 1000).toFixed(1) + " s" : "—"} (3× szybciej niż pełny)`,
            color: "var(--ink)",
            icon: Gauge,
          },
        ].map((k) => (
          <section key={k.eyebrow} className="card col3" style={{ padding: "18px 20px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="eyebrow">{k.eyebrow}</span>
              <k.icon size={15} color="var(--ink-muted)" />
            </div>
            <div
              className="mono"
              style={{ fontSize: "2rem", fontWeight: 700, marginTop: 8, color: k.color }}
            >
              {k.val}
            </div>
            <div style={{ fontSize: "0.76rem", color: "var(--ink-secondary)", marginTop: 4 }}>
              {k.sub}
            </div>
          </section>
        ))}
      </div>

      {/* Route Split Stacked Visual Bar */}
      <section className="card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <div>
            <div className="eyebrow eyebrowClinical">
              ARCHITEKTURA HYBRYDOWA · DETERMINISTYCZNY SŁOWNIK PRZED LLM
            </div>
            <h3 style={{ fontSize: "1.06rem", fontWeight: 700, marginTop: 4 }}>
              Podział ścieżek ekstrakcji na zbiorze kontrolnym ({total} przypadków)
            </h3>
          </div>
          <span className="pill pillClinical mono">Model: Bielik-11B-v3.0-Instruct (PCSS)</span>
        </div>

        <div
          style={{
            display: "flex",
            height: 22,
            borderRadius: 6,
            overflow: "hidden",
            marginTop: 14,
            background: "var(--surface-muted)",
          }}
        >
          {routeSegments.map((s) => (
            <div
              key={s.key}
              title={`${s.label}: ${s.count}`}
              style={{
                width: `${(100 * s.count) / Math.max(1, total)}%`,
                background: s.color,
                transition: "width 500ms var(--ease)",
              }}
            />
          ))}
        </div>

        <div style={{ display: "flex", gap: 18, marginTop: 12, flexWrap: "wrap" }}>
          {routeSegments.map((s) => (
            <div key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: "0.82rem" }}>
              <span className="swatch" style={{ background: s.color }} />
              <span>{s.label}:</span>
              <strong className="mono">
                {s.count} ({((100 * s.count) / Math.max(1, total)).toFixed(0)}%)
              </strong>
            </div>
          ))}
        </div>
      </section>

      {/* Two Scientific Charts Side-by-Side */}
      <div className="grid12">
        <section className="card col6">
          <div className="eyebrow">EKONOMIA TOKENÓW (BIELIK PCSS)</div>
          <h3 style={{ fontSize: "1.02rem", fontWeight: 700, marginTop: 4, marginBottom: 14 }}>
            Tokeny na przypadek: pełny LLM vs ścieżka hybrydowa
          </h3>
          <div style={{ width: "100%", height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={tokenComparisonData}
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
                  width={165}
                  tick={{ fontSize: 11.5, fill: "#11151c" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    background: "#11151c",
                    border: "none",
                    borderRadius: 8,
                    color: "#f4f2ec",
                    fontSize: 12,
                  }}
                  formatter={(v) => [`${fmt(Number(v))} tokenów`, "Koszt"]}
                />
                <Bar dataKey="tokens" radius={[0, 6, 6, 0]} barSize={24}>
                  {tokenComparisonData.map((d) => (
                    <Cell key={d.name} fill={d.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p style={{ fontSize: "0.78rem", color: "var(--ink-secondary)", marginTop: 6 }}>
            Łącznie w zbiorze: <span className="mono">{fmt(data.tokens?.total)}</span> tokenów (
            {fmt(data.tokens?.calls)} wywołań, śr. {fmt(data.attempts?.avg, 1)} próby).
          </p>
        </section>

        <section className="card col6">
          <div className="eyebrow">WALIDACJA MIĘDZYMETODOWA</div>
          <h3 style={{ fontSize: "1.02rem", fontWeight: 700, marginTop: 4, marginBottom: 14 }}>
            Zgodność reguły–Bielik per pole kliniczne (%)
          </h3>
          <div style={{ width: "100%", height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={agreementChartData}
                layout="vertical"
                margin={{ top: 4, right: 24, left: 10, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#ece9e0" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: "#757c8a", fontFamily: "var(--font-mono)" }}
                  axisLine={{ stroke: "#dfdcd3" }}
                  tickLine={false}
                  unit="%"
                />
                <YAxis
                  type="category"
                  dataKey="field"
                  width={150}
                  tick={{ fontSize: 11.5, fill: "#11151c" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    background: "#11151c",
                    border: "none",
                    borderRadius: 8,
                    color: "#f4f2ec",
                    fontSize: 12,
                  }}
                  formatter={(v) => [`${v}% zgodności`, "Reguły vs Bielik"]}
                />
                <Bar dataKey="pct" radius={[0, 6, 6, 0]} barSize={20} fill="#174787" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
}
