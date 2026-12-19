"use client";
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
  participant_role: "Rola",
  mechanism: "Mechanizm",
  age_band: "Wiek",
  injury_findings: "Urazy",
  outcome: "Hospitalizacja",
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
        <p style={{ color: "var(--ink-muted)" }}>Brak danych o ekstrakcji.</p>
      </section>
    );
  }

  const agreement = data.agreement ?? [];
  const compared = agreement.reduce((s, a) => s + (a.compared ?? 0), 0);
  const agreed = agreement.reduce((s, a) => s + (a.agreed ?? 0), 0);
  const overallAgreement = compared > 0 ? (100 * agreed) / compared : null;

  const fullPcss = 3122;
  const savingsPct = Math.round(
    (1 - (data.tokens?.avg_per_case ?? 697) / fullPcss) * 100,
  );

  const tokenData = [
    { name: "Pełny LLM (PCSS)", tokens: fullPcss, color: "#c8c4b8" },
    { name: "Reguły + Bielik (luki)", tokens: Math.round(data.tokens?.avg_per_call ?? 1230), color: "#5e35d1" },
    { name: "Średnio / przypadek", tokens: Math.round(data.tokens?.avg_per_case ?? 697), color: "#0f7650" },
  ];

  const agreementData = agreement.map((a) => ({
    field: fieldLabels[a.field] ?? a.field,
    pct: a.compared > 0 ? Math.round((100 * a.agreed) / a.compared) : 0,
  }));

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* 3 crisp metrics */}
      <div className="grid12">
        {[
          {
            label: "Oszczędność tokenów",
            val: `-${savingsPct}%`,
            sub: `${fmt(data.tokens?.avg_per_case)} vs 3 122 / przypadek`,
            color: "var(--emerald)",
          },
          {
            label: "Bez pełnego LLM",
            val: data.pcss_avoided_pct == null ? "—" : `${fmt(data.pcss_avoided_pct)}%`,
            sub: `${data.routes.rules} reguły · ${data.routes.partial} reguły + Bielik`,
            color: "var(--clinical)",
          },
          {
            label: "Zgodność reguły–Bielik",
            val: overallAgreement == null ? "—" : `${fmt(overallAgreement, 1)}%`,
            sub: `Średni czas: ${data.latency_ms?.avg ? (data.latency_ms.avg / 1000).toFixed(1) + " s" : "—"}`,
            color: "var(--cobalt)",
          },
        ].map((k) => (
          <div key={k.label} className="card col4" style={{ padding: "18px 20px" }}>
            <div style={{ fontSize: "0.8rem", color: "var(--ink-secondary)", fontWeight: 600 }}>
              {k.label}
            </div>
            <div className="mono" style={{ fontSize: "2rem", fontWeight: 700, marginTop: 6, color: k.color }}>
              {k.val}
            </div>
            <div style={{ fontSize: "0.76rem", color: "var(--ink-muted)", marginTop: 4 }}>
              {k.sub}
            </div>
          </div>
        ))}
      </div>

      {/* 2 clean charts */}
      <div className="grid12">
        <section className="card col6">
          <h3 style={{ fontSize: "0.98rem", fontWeight: 700, marginBottom: 14 }}>
            Zużycie tokenów na przypadek
          </h3>
          <div style={{ width: "100%", height: 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={tokenData} layout="vertical" margin={{ top: 0, right: 20, left: 6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#ece9e0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: "#757c8a", fontFamily: "var(--font-mono)" }} axisLine={{ stroke: "#dfdcd3" }} tickLine={false} />
                <YAxis type="category" dataKey="name" width={145} tick={{ fontSize: 11.5, fill: "#11151c" }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ background: "#11151c", border: "none", borderRadius: 8, color: "#f4f2ec", fontSize: 12 }}
                  formatter={(v) => [`${fmt(Number(v))} tokenów`, "Koszt"]}
                />
                <Bar dataKey="tokens" radius={[0, 6, 6, 0]} barSize={24}>
                  {tokenData.map((d) => (
                    <Cell key={d.name} fill={d.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card col6">
          <h3 style={{ fontSize: "0.98rem", fontWeight: 700, marginBottom: 14 }}>
            Zgodność reguły–Bielik per pole (%)
          </h3>
          <div style={{ width: "100%", height: 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={agreementData} layout="vertical" margin={{ top: 0, right: 20, left: 6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#ece9e0" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: "#757c8a", fontFamily: "var(--font-mono)" }} axisLine={{ stroke: "#dfdcd3" }} tickLine={false} />
                <YAxis type="category" dataKey="field" width={115} tick={{ fontSize: 11.5, fill: "#11151c" }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ background: "#11151c", border: "none", borderRadius: 8, color: "#f4f2ec", fontSize: 12 }}
                  formatter={(v) => [`${v}%`, "Zgodność"]}
                />
                <Bar dataKey="pct" radius={[0, 6, 6, 0]} barSize={18} fill="#174787" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
}
