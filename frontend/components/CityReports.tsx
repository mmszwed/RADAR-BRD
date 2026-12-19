"use client";
import { useEffect, useState, type ReactNode } from "react";
import {
  Database,
  Filter,
  Megaphone,
  MapPinned,
  Route,
  ScanLine,
} from "lucide-react";
import type { Api } from "./api";

type CitySource = {
  name: string;
  url: string;
  portal: string | null;
  license: string | null;
  fetched_at: string | null;
  imported_at: string | null;
  rows_read: number;
  rows_imported: number;
  ruleset_version: string | null;
};
type CityCategory = {
  category: string | null;
  subcategory: string | null;
  transport: "transport" | "other" | "uncertain";
  problem_code: string | null;
  reason: string | null;
  count: number;
};
type CityProblem = {
  problem_code: string;
  problem_type: string | null;
  count: number;
  unique_count: number;
  clusters: number;
};
type CitySummary = {
  total: number;
  transport: number;
  other: number;
  uncertain: number;
  duplicates: number;
  identical_rows: number;
  without_location: number;
  in_clusters: number;
  clusters: number;
  first_at: string | null;
  last_at: string | null;
  rules: { ruleset: string; duplicate: string; cluster: string; link: string };
  problem_labels: Record<string, string>;
  categories: CityCategory[];
  problems: CityProblem[];
  sources: CitySource[];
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
  category: string | null;
  subcategory: string | null;
  status: string | null;
  handler: string | null;
  district: string | null;
  address: string | null;
  support: number | null;
  latitude: number | null;
  longitude: number | null;
  transport: "transport" | "other" | "uncertain" | null;
  transport_reason: string | null;
  problem_code: string | null;
  problem_type: string | null;
  problem_reason: string | null;
  problem_evidence: string | null;
  duplicate_of: string | null;
  duplicate_reason: string | null;
  cluster_id: string | null;
  source_rows: number;
};
type CityLink = {
  fact_id: string;
  vehicle: string | null;
  mechanism: string | null;
  contact_date: string | null;
  label: string | null;
  latitude: number | null;
  longitude: number | null;
  reports_nearby: Record<string, number>;
  nearest_cluster: {
    id: string;
    problem_code: string;
    report_count: number;
    address: string | null;
    distance_m: number | null;
  } | null;
};

const decisionLabels: Record<string, string> = {
  transport: "transportowe",
  other: "nietransportowe",
  uncertain: "niepewne",
};

const txt = (v: unknown) =>
  v === null || v === undefined || v === "" ? "—" : String(v);

const fmtNum = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pl-PL");

const fmtDate = (s: string | null | undefined, time = true) => {
  if (!s) return "—";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString(
    "pl-PL",
    time
      ? { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Warsaw" }
      : { dateStyle: "short", timeZone: "Europe/Warsaw" },
  );
};

const sorText = (v: unknown) =>
  Array.isArray(v) ? String(v.length) : typeof v === "number" ? String(v) : "—";

const errText = (e: unknown) =>
  e instanceof Error ? e.message : "Nie udało się pobrać danych.";

export function CityReports({
  api,
  ds,
  analyst,
}: {
  api: Api;
  ds: string | null;
  analyst: boolean;
}) {
  const [summary, setSummary] = useState<CitySummary | null>(null),
    [summaryErr, setSummaryErr] = useState(""),
    [importing, setImporting] = useState(false),
    [importErr, setImportErr] = useState(""),
    [serial, setSerial] = useState(0);
  const [problem, setProblem] = useState(""),
    [clusters, setClusters] = useState<CityCluster[]>([]),
    [clustersReason, setClustersReason] = useState(""),
    [clustersErr, setClustersErr] = useState("");
  const [clusterId, setClusterId] = useState(""),
    [clusterReports, setClusterReports] = useState<CityReport[]>([]),
    [reportsLoading, setReportsLoading] = useState(false),
    [reportsErr, setReportsErr] = useState("");
  const [links, setLinks] = useState<CityLink[]>([]),
    [linksReason, setLinksReason] = useState(""),
    [linksErr, setLinksErr] = useState("");

  useEffect(() => {
    let active = true;
    api<CitySummary>("/city/reports/summary")
      .then((s) => {
        if (!active) return;
        setSummary(s);
        setSummaryErr("");
      })
      .catch((e: unknown) => {
        if (active) setSummaryErr(errText(e));
      });
    return () => {
      active = false;
    };
  }, [api, serial]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ limit: "50" });
    if (problem) params.set("problem", problem);
    if (ds) params.set("dataset_id", ds);
    api<{ items: CityCluster[]; reason: string }>(
      "/city/clusters?" + params.toString(),
    )
      .then((r) => {
        if (!active) return;
        setClusters(r.items);
        setClustersReason(r.reason);
        setClustersErr("");
      })
      .catch((e: unknown) => {
        if (!active) return;
        setClusters([]);
        setClustersErr(errText(e));
      });
    return () => {
      active = false;
    };
  }, [api, ds, problem, serial]);

  useEffect(() => {
    if (!clusterId) return;
    let active = true;
    api<{ items: CityReport[] }>(
      `/city/reports?cluster_id=${encodeURIComponent(clusterId)}&limit=50&offset=0`,
    )
      .then((r) => {
        if (!active) return;
        setClusterReports(r.items);
        setReportsErr("");
        setReportsLoading(false);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setReportsErr(errText(e));
        setReportsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, clusterId, serial]);

  useEffect(() => {
    if (!ds) return;
    let active = true;
    api<{ items: CityLink[]; reason: string }>(
      `/city/links?dataset_id=${encodeURIComponent(ds)}`,
    )
      .then((r) => {
        if (!active) return;
        setLinks(r.items);
        setLinksReason(r.reason);
        setLinksErr("");
      })
      .catch((e: unknown) => {
        if (!active) return;
        setLinks([]);
        setLinksErr(errText(e));
      });
    return () => {
      active = false;
    };
  }, [api, ds, serial]);

  async function importReports() {
    setImporting(true);
    setImportErr("");
    try {
      const s = await api<CitySummary>("/city/reports/import", "POST");
      setSummary(s);
      setSerial((x) => x + 1);
    } catch (e) {
      setImportErr(errText(e));
    } finally {
      setImporting(false);
    }
  }

  function pickCluster(id: string) {
    setClusterReports([]);
    setReportsErr("");
    setClusterId(id === clusterId ? "" : id);
    setReportsLoading(id !== clusterId);
  }

  const header = (icon: ReactNode, title: string) => (
    <div className="sectionTitle">
      {icon}
      <h2>{title}</h2>
    </div>
  );

  if (!summary) {
    return (
      <section className="panel">
        {header(<Megaphone />, "Zgłoszenia Smart City")}
        {summaryErr ? (
          <p className="notice">{summaryErr}</p>
        ) : (
          <p role="status">Wczytywanie zgłoszeń…</p>
        )}
      </section>
    );
  }

  const labelOf = (code: string | null | undefined) =>
    code ? (summary.problem_labels[code] ?? code) : "—";

  if (summary.total === 0) {
    return (
      <section className="panel">
        {header(<Megaphone />, "Zgłoszenia Smart City")}
        <p>Brak zgłoszeń w bazie.</p>
        {analyst && (
          <button
            className="primary"
            disabled={importing}
            onClick={importReports}
          >
            {importing
              ? "Wczytywanie… (to może potrwać do 2 minut)"
              : "Wczytaj zgłoszenia Smart City"}
          </button>
        )}
        {importErr && <p className="notice">{importErr}</p>}
      </section>
    );
  }

  const metrics: { label: string; value: number }[] = [
    { label: "Wszystkie", value: summary.total },
    { label: "Transportowe", value: summary.transport },
    { label: "Nietransportowe", value: summary.other },
    { label: "Niepewne", value: summary.uncertain },
    { label: "Możliwe duplikaty", value: summary.duplicates },
    { label: "Skupiska", value: summary.clusters },
  ];

  return (
    <div className="stack">
      <section className="panel">
        {header(<Megaphone />, "Zgłoszenia Smart City")}
        {summaryErr && <p className="notice">{summaryErr}</p>}
        <div className="metrics">
          {metrics.map((m) => (
            <div className="metric" key={m.label}>
              <span>{m.label}</span>
              <b>{fmtNum(m.value)}</b>
            </div>
          ))}
        </div>
        <p>
          Zakres dat: {fmtDate(summary.first_at, false)} –{" "}
          {fmtDate(summary.last_at, false)}
        </p>
      </section>

      <section className="panel">
        {header(<Database />, "Źródło")}
        {summary.sources.length === 0 && <p>Brak danych o źródle.</p>}
        {summary.sources.map((s, i) => (
          <div key={i}>
            <p>
              <a href={s.url} target="_blank" rel="noopener noreferrer">
                {s.name}
              </a>
            </p>
            <dl>
              <dt>Portal</dt>
              <dd>{txt(s.portal)}</dd>
              <dt>Licencja</dt>
              <dd>{txt(s.license)}</dd>
              <dt>Data pobrania</dt>
              <dd>{fmtDate(s.fetched_at)}</dd>
              <dt>Wczytano wierszy</dt>
              <dd>
                {fmtNum(s.rows_imported)} z {fmtNum(s.rows_read)}
              </dd>
              <dt>Wersja reguł</dt>
              <dd>{txt(s.ruleset_version)}</dd>
            </dl>
          </div>
        ))}
        <h3>Zasady</h3>
        <ul>
          <li>{txt(summary.rules.duplicate)}</li>
          <li>{txt(summary.rules.cluster)}</li>
          <li>{txt(summary.rules.link)}</li>
        </ul>
      </section>

      <section className="panel">
        {header(<Filter />, "Filtr transportowy według kategorii")}
        <table>
          <thead>
            <tr>
              <th>Kategoria / podkategoria</th>
              <th>Decyzja</th>
              <th>Rodzaj problemu</th>
              <th>Liczba</th>
              <th>Uzasadnienie</th>
            </tr>
          </thead>
          <tbody>
            {summary.categories.map((c, i) => (
              <tr key={i}>
                <td>
                  {txt(c.category)}
                  {c.subcategory ? ` / ${c.subcategory}` : ""}
                </td>
                <td>{decisionLabels[c.transport] ?? txt(c.transport)}</td>
                <td>{labelOf(c.problem_code)}</td>
                <td>{fmtNum(c.count)}</td>
                <td>{txt(c.reason)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel">
        {header(<ScanLine />, "Rodzaje problemów")}
        <table>
          <thead>
            <tr>
              <th>Opis</th>
              <th>Typ</th>
              <th>Wszystkie</th>
              <th>Unikalne</th>
              <th>Skupiska</th>
            </tr>
          </thead>
          <tbody>
            {summary.problems.map((p) => (
              <tr key={p.problem_code}>
                <td>
                  <button
                    className="link"
                    onClick={() => setProblem(p.problem_code)}
                  >
                    {labelOf(p.problem_code)}
                  </button>
                </td>
                <td>{txt(p.problem_type)}</td>
                <td>{fmtNum(p.count)}</td>
                <td>{fmtNum(p.unique_count)}</td>
                <td>{fmtNum(p.clusters)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel">
        {header(<MapPinned />, "Skupiska zgłoszeń")}
        {problem && (
          <p>
            Filtr problemu: <b>{labelOf(problem)}</b>{" "}
            <button className="link" onClick={() => setProblem("")}>
              pokaż wszystkie
            </button>
          </p>
        )}
        {clustersReason && <p>{clustersReason}</p>}
        {clustersErr && <p className="notice">{clustersErr}</p>}
        {!clustersErr && clusters.length === 0 && (
          <p>Brak skupisk dla wybranego filtra.</p>
        )}
        {clusters.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Problem</th>
                <th>Adres</th>
                <th>Osiedle</th>
                <th>Zgłoszenia</th>
                <th>Poparcie</th>
                <th>Okres</th>
                <th>Promień (m)</th>
                <th>Adresat</th>
                {ds && <th>Przypadki SOR w pobliżu</th>}
              </tr>
            </thead>
            <tbody>
              {clusters.map((c) => (
                <tr key={c.id}>
                  <td>
                    <button
                      className="link"
                      aria-pressed={clusterId === c.id}
                      onClick={() => pickCluster(c.id)}
                    >
                      {labelOf(c.problem_code)}
                    </button>
                  </td>
                  <td>{txt(c.address)}</td>
                  <td>{txt(c.district)}</td>
                  <td>{fmtNum(c.report_count)}</td>
                  <td>{fmtNum(c.support_sum)}</td>
                  <td>
                    {fmtDate(c.first_at, false)} – {fmtDate(c.last_at, false)}
                  </td>
                  <td>{fmtNum(c.radius_m)}</td>
                  <td>{txt(c.handler)}</td>
                  {ds && <td>{sorText(c.sor_cases)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {clusterId && (
          <>
            <h3>Zgłoszenia skupiska</h3>
            {reportsErr && <p className="notice">{reportsErr}</p>}
            {reportsLoading && <p role="status">Wczytywanie zgłoszeń…</p>}
            {!reportsLoading && !reportsErr && clusterReports.length === 0 && (
              <p>Brak zgłoszeń w tym skupisku.</p>
            )}
            {clusterReports.length > 0 && (
              <table>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Adres</th>
                    <th>Status</th>
                    <th>Poparcie</th>
                    <th>Uzasadnienie filtra</th>
                    <th>Rodzaj problemu</th>
                    <th>Duplikat</th>
                  </tr>
                </thead>
                <tbody>
                  {clusterReports.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {fmtDate(r.reported_at)}
                        {r.source_rows > 1 && (
                          <small>
                            {" "}
                            (identyczne wiersze w pliku: {r.source_rows})
                          </small>
                        )}
                      </td>
                      <td>{txt(r.address)}</td>
                      <td>{txt(r.status)}</td>
                      <td>{fmtNum(r.support)}</td>
                      <td>
                        <b>{decisionLabels[r.transport ?? ""] ?? "—"}</b>
                        {r.transport_reason ? `: ${r.transport_reason}` : ""}
                      </td>
                      <td>
                        {labelOf(r.problem_code)}
                        {r.problem_reason ? `: ${r.problem_reason}` : ""}
                        {r.problem_evidence && (
                          <small>
                            <br />
                            Cytat: „{r.problem_evidence}”
                          </small>
                        )}
                      </td>
                      <td>{txt(r.duplicate_reason)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </section>

      <section className="panel">
        {header(<Route />, "Powiązanie z SOR")}
        {!ds ? (
          <p>Wybierz zbiór SOR, aby zobaczyć powiązania.</p>
        ) : (
          <>
            {linksReason && <p>{linksReason}</p>}
            {linksErr && <p className="notice">{linksErr}</p>}
            {!linksErr && links.length === 0 && (
              <p>
                W tym zbiorze nie ma potwierdzonych miejsc zdarzeń SOR.
                Powiązanie wymaga zatwierdzonej lokalizacji.
              </p>
            )}
            {links.length > 0 && (
              <table>
                <thead>
                  <tr>
                    <th>Miejsce</th>
                    <th>Pojazd</th>
                    <th>Mechanizm</th>
                    <th>Data</th>
                    <th>Zgłoszenia w pobliżu</th>
                    <th>Najbliższe skupisko</th>
                  </tr>
                </thead>
                <tbody>
                  {links.map((l) => (
                    <tr key={l.fact_id}>
                      <td>{txt(l.label)}</td>
                      <td>{txt(l.vehicle)}</td>
                      <td>{txt(l.mechanism)}</td>
                      <td>{fmtDate(l.contact_date, false)}</td>
                      <td>
                        {Object.keys(l.reports_nearby).length === 0
                          ? "—"
                          : Object.entries(l.reports_nearby)
                              .map(([k, v]) => `${labelOf(k)}: ${v}`)
                              .join(", ")}
                      </td>
                      <td>
                        {l.nearest_cluster
                          ? `${txt(l.nearest_cluster.address)}, liczba: ${l.nearest_cluster.report_count}, ${fmtNum(l.nearest_cluster.distance_m)} m`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </section>
    </div>
  );
}
