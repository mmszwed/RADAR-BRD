"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Contrast,
  Database,
  Download,
  FileText,
  History,
  Printer,
  Sliders,
  Sparkles,
  TrendingDown,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  client,
  label,
  loadPages,
  type Dataset,
  type List,
  type Summary,
} from "./api";
import type { Effectiveness } from "./ExtractionStats";
import { useToast } from "./ui/ToastProvider";

type Section = "overview" | "history" | "simulator" | "report";
type Breakdown = { key: string; count: number; assertion?: string };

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

type ChangeDetail = ChangeRow & {
  series: {
    month: string;
    phase: "przed" | "budowa" | "po";
    site: number;
    comparison: number;
  }[];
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

type CityCluster = {
  id: string;
  problem_code: string;
  report_count: number;
  address: string | null;
  district: string | null;
  sor_cases: unknown;
};

type BriefResult = {
  engine: string;
  mode: string;
  generated_at: string;
  paragraphs: string[];
};

const ACTION_MEDICAL_TARGET: Record<string, string> = {
  CYCLEWAY_NEW: "Kolizje rower / hulajnoga elektryczna z pojazdem silnikowym (złamania, urazy głowy)",
  SPEED_LIMIT_30: "Potrącenia pieszych oraz ciężkie kolizje boczne na ulicach zbiorczych i osiedlowych",
  SPEED_HUMPS: "Zdarzenia z udziałem pieszych i mikromobilności na ulicach osiedlowych bez torowisk",
  REFUGE_ISLAND: "Potrącenia pieszych na przejściach wielopasmowych (arterie i ulice zbiorcze)",
  RAISED_CROSSING: "Potrącenia pieszych w strefach dojść do przystanków i szkół",
  SIGNAL_NEW: "Ciężkie potrącenia na przejściach o dużym natężeniu ruchu kołowego",
  ROUNDABOUT: "Kolizje czołowe i boczne pojazdów (wypadki ze skutkiem ciężkim / KSI)",
  ROAD_DIET: "Kolizje na przekrojach 4-pasowych oraz potrącenia pieszych na przejściach",
  LIGHTING: "Zdarzenia po zmroku (piesi, rowerzyści, hulajnogi — ograniczona widoczność)",
  SURFACE_RENEWAL: "Upadki rowerzystów i użytkowników hulajnóg na nierównościach i ubytkach",
};

const verdictRank: Record<string, number> = {
  pomogło: 0,
  pogorszyło: 1,
  "brak pewnego efektu": 2,
  "za mało zdarzeń": 3,
  "nie do oceny": 4,
};

const fmt = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pl-PL");

const fmtPct = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v > 0 ? `+${v}%` : `${v}%`;

const sorCount = (v: unknown) =>
  Array.isArray(v) ? v.length : typeof v === "number" ? v : 0;

export function ImpactStudio({ municipalLayout = false }: { municipalLayout?: boolean }) {
  const toast = useToast();
  const [token] = useState("demo-officer");
  const api = useMemo(() => client(token), [token]);

  const [section, setSection] = useState<Section>("overview");
  const [highContrast, setHighContrast] = useState(false);

  // Real datasets (UUID-safe for FastAPI)
  const [sets, setSets] = useState<Dataset[]>([]);
  const [ds, setDs] = useState("");

  // City & SOR data
  const [citySummary, setCitySummary] = useState<{
    total: number;
    transport: number;
    clusters: number;
    problem_labels?: Record<string, string>;
  } | null>(null);
  const [clusters, setClusters] = useState<CityCluster[]>([]);
  const [sorSummary, setSorSummary] = useState<Summary | null>(null);
  const [medGroup, setMedGroup] = useState<"injury" | "vehicle" | "mechanism">("injury");
  const [breakdown, setBreakdown] = useState<Breakdown[]>([]);
  const [effStats, setEffStats] = useState<Effectiveness | null>(null);

  // Existing /effects/* backend data
  const [changes, setChanges] = useState<ChangeRow[]>([]);
  const [changesMethod, setChangesMethod] = useState("");
  const [verdictFilter, setVerdictFilter] = useState<string>("all");
  const [selectedChangeId, setSelectedChangeId] = useState("");
  const [changeDetail, setChangeDetail] = useState<ChangeDetail | null>(null);

  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [libraryNote, setLibraryNote] = useState("");

  // Multi-scenario simulator state
  const [simStreet, setSimStreet] = useState("zbiorcza");
  const [baselineEvents, setBaselineEvents] = useState(48);
  const [pickedActions, setPickedActions] = useState<string[]>([
    "CYCLEWAY_NEW",
    "SPEED_LIMIT_30",
    "RAISED_CROSSING",
  ]);

  // Bielik PCSS Executive Brief state
  const [brief, setBrief] = useState<BriefResult | null>(null);
  const [generatingBrief, setGeneratingBrief] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);

  // 1. Load datasets + /effects/changes + /effects/library + /city/reports/summary
  useEffect(() => {
    let active = true;
    Promise.all([
      loadPages<Dataset>(api, "/datasets?", Infinity).catch(() => ({ items: [] as Dataset[] })),
      api<{ total: number; transport: number; clusters: number; problem_labels?: Record<string, string> }>(
        "/city/reports/summary",
      ).catch(() => null),
      api<{ items: ChangeRow[]; method?: string }>("/effects/changes").catch(() => ({
        items: [] as ChangeRow[],
        method: "",
      })),
      api<{ items: LibraryItem[]; note?: string }>("/effects/library").catch(() => ({
        items: [] as LibraryItem[],
        note: "",
      })),
    ]).then(([dsList, cs, ch, lib]) => {
      if (!active) return;
      setSets(dsList.items);
      setDs((prev) =>
        dsList.items.some((x) => x.id === prev)
          ? prev
          : (dsList.items.find((x) => x.name.toLowerCase().includes("pitch"))?.id ??
            dsList.items.find((x) => x.name.includes("Próbka"))?.id ??
            dsList.items[0]?.id ??
            ""),
      );
      if (cs) setCitySummary(cs);
      const sorted = [...ch.items].sort((a, b) => {
        const ra = verdictRank[a.verdict] ?? 9;
        const rb = verdictRank[b.verdict] ?? 9;
        if (ra !== rb) return ra - rb;
        return (b.before ?? 0) - (a.before ?? 0);
      });
      setChanges(sorted);
      setChangesMethod(ch.method ?? "");
      if (sorted[0]) setSelectedChangeId((prev) => prev || sorted[0].id);
      setLibrary(lib.items);
      setLibraryNote(lib.note ?? "");
    });
    return () => {
      active = false;
    };
  }, [api]);

  // 2. Load dataset-scoped SOR summary, clusters & Bielik extraction metrics
  useEffect(() => {
    if (!ds) return;
    let active = true;
    const enc = encodeURIComponent(ds);
    Promise.all([
      api<Summary>(`/analytics/summary?dataset_id=${enc}`).catch(() => null),
      api<{ items: CityCluster[] }>(`/city/clusters?dataset_id=${enc}&limit=12`).catch(() => ({
        items: [] as CityCluster[],
      })),
      api<Effectiveness>(`/review/effectiveness?dataset_id=${enc}`).catch(() => null),
    ]).then(([ss, cl, ef]) => {
      if (!active) return;
      setSorSummary(ss);
      setClusters(cl.items);
      setEffStats(ef);
    });
    return () => {
      active = false;
    };
  }, [api, ds]);

  useEffect(() => {
    if (!ds) return;
    let active = true;
    api<List<Breakdown>>(
      `/analytics/breakdown?dataset_id=${encodeURIComponent(ds)}&group_by=${medGroup}`,
    )
      .then((r) => active && setBreakdown(r.items))
      .catch(() => active && setBreakdown([]));
    return () => {
      active = false;
    };
  }, [api, ds, medGroup]);

  // 3. Load detailed before/after series for selected change
  useEffect(() => {
    if (!selectedChangeId) return;
    let active = true;
    api<ChangeDetail>(`/effects/changes/${encodeURIComponent(selectedChangeId)}`)
      .then((d) => active && setChangeDetail(d))
      .catch(() => active && setChangeDetail(null));
    return () => {
      active = false;
    };
  }, [api, selectedChangeId]);

  const evaluatedChanges = useMemo(
    () => changes.filter((c) => c.eligible && c.verdict !== "nie do oceny"),
    [changes],
  );
  const helpedChanges = useMemo(
    () => evaluatedChanges.filter((c) => c.verdict === "pomogło"),
    [evaluatedChanges],
  );
  const filteredChanges = useMemo(
    () =>
      verdictFilter === "all"
        ? changes
        : changes.filter((c) => c.verdict === verdictFilter),
    [changes, verdictFilter],
  );

  // Normalized comparison series for Before/After chart
  const historyChartData = useMemo(() => {
    const series = changeDetail?.series ?? [];
    if (!series.length) return [];
    const pre = series.filter((s) => s.phase === "przed");
    const preSite = pre.reduce((a, p) => a + p.site, 0) / Math.max(1, pre.length);
    const preComp = pre.reduce((a, p) => a + p.comparison, 0) / Math.max(1, pre.length);
    const ratio = preComp > 0 ? preSite / preComp : 0;
    return series.map((s) => ({
      month: s.month,
      phase: s.phase,
      site: s.site,
      comparison: Number((s.comparison * ratio).toFixed(1)),
    }));
  }, [changeDetail]);

  const firstBuildMonth = historyChartData.find((p) => p.phase === "budowa")?.month;
  const firstAfterMonth = historyChartData.find((p) => p.phase === "po")?.month;
  const lastMonth = historyChartData[historyChartData.length - 1]?.month;

  // Simulator options for chosen street type
  const simCatalog = useMemo(
    () => library.filter((x) => x.street_type === simStreet),
    [library, simStreet],
  );

  const selectedScenarios = useMemo(() => {
    const matches = simCatalog.filter((x) => pickedActions.includes(x.action));
    const list = matches.length ? matches : simCatalog.slice(0, 3);
    return list.slice(0, 3).map((item) => {
      const cmf = item.result?.cmf ?? null;
      const effectPct = cmf != null ? Math.round((cmf - 1) * 100) : null;
      const projected = cmf != null ? Math.round(baselineEvents * cmf) : baselineEvents;
      const prevented = cmf != null ? Math.max(0, baselineEvents - projected) : null;
      const lowPct = item.result ? Math.round((item.result.low - 1) * 100) : null;
      const highPct = item.result ? Math.round((item.result.high - 1) * 100) : null;
      return {
        ...item,
        effectPct,
        projected,
        prevented,
        lowPct,
        highPct,
      };
    });
  }, [simCatalog, pickedActions, baselineEvents]);

  const simChartData = useMemo(() => {
    return [
      {
        name: "Stan obecny (bez zmian)",
        events: baselineEvents,
        color: "#64748b",
      },
      ...selectedScenarios.map((s, idx) => ({
        name: s.title.length > 26 ? s.title.slice(0, 25) + "…" : s.title,
        events: s.projected,
        color: idx === 0 ? "#005ca9" : idx === 1 ? "#1b7f4b" : "#0f253c",
      })),
    ];
  }, [baselineEvents, selectedScenarios]);

  function toggleSimAction(code: string) {
    setPickedActions((curr) => {
      if (curr.includes(code)) return curr.filter((x) => x !== code);
      if (curr.length >= 3) return [...curr.slice(1), code];
      return [...curr, code];
    });
  }

  async function generateBrief() {
    setGeneratingBrief(true);
    try {
      const res = await fetch("/api/impact/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cityTotal: citySummary?.total ?? null,
          clustersTotal: citySummary?.clusters ?? null,
          sorCases: sorSummary?.case_count ?? null,
          sorConfirmedInjuries: sorSummary?.confirmed_injury_case_count ?? null,
          evaluatedCount: evaluatedChanges.length,
          helpedCount: helpedChanges.length,
          selectedChange: changeDetail
            ? {
                street: changeDetail.street,
                title: changeDetail.title,
                verdict: changeDetail.verdict,
                before: changeDetail.before,
                after: changeDetail.after,
                effect_pct: changeDetail.effect_pct,
                window_months: changeDetail.window_months,
              }
            : null,
          scenarios: selectedScenarios.map((s) => ({
            title: s.title,
            streetLabel: s.street_label,
            effectPct: s.effectPct,
            preventedPerYear: s.prevented,
            basis: s.basis,
            source: s.prior?.source,
          })),
          baselineEvents,
        }),
      });
      if (!res.ok) throw Error("Nie udało się wygenerować podsumowania.");
      const data = (await res.json()) as BriefResult;
      setBrief(data);
      toast.success("Wygenerowano syntezę strategiczną", data.engine);
    } catch (e) {
      toast.error("Błąd generowania raportu", e instanceof Error ? e.message : "");
    } finally {
      setGeneratingBrief(false);
    }
  }

  // Auto-generate initial deterministic/Bielik brief when entering Report section
  useEffect(() => {
    if (section === "report" && !brief && !generatingBrief && changes.length > 0) {
      void generateBrief();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, changes.length]);

  async function exportReport(format: "pdf" | "docx") {
    setExporting(format);
    try {
      const today = new Date().toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" });
      const payload = {
        format,
        doc: {
          number: "RADAR-IMPACT/POZ/2026/01",
          date: today,
          recipient: "Prezydent Miasta Poznania · Zarząd Dróg Miejskich · Miejski Inżynier Ruchu",
          subject: "Raport strategiczny RADAR Impact — skuteczność inwestycji i scenariusze BRD",
          body: brief?.paragraphs ?? [
            "Raport strategiczny łączący dane Smart City Poznań, zagregowane wskaźniki medyczne SOR oraz analizę przed/po inwestycji metodą Hauera.",
          ],
          evidence: [
            { label: "Zgłoszenia Smart City Poznań", value: `${fmt(citySummary?.total)} (skupiska: ${fmt(citySummary?.clusters)})` },
            { label: "Zbiór SOR (dane syntetyczne)", value: `${fmt(sorSummary?.case_count)} przypadków (potwierdzone urazy: ${fmt(sorSummary?.confirmed_injury_case_count)})` },
            { label: "Ocenione inwestycje historyczne", value: `${evaluatedChanges.length} (potwierdzony efekt 'pomogło': ${helpedChanges.length})` },
            {
              label: "Analizowany przykład przed/po",
              value: changeDetail
                ? `${changeDetail.street} — ${changeDetail.title} (${fmtPct(changeDetail.effect_pct)}, werdykt: ${changeDetail.verdict})`
                : "—",
            },
          ],
          horizons: [
            {
              horizon: `Porównanie hipotetycznych scenariuszy (baza: ${baselineEvents} zdarzeń/rok, ulica: ${simStreet})`,
              items: selectedScenarios.map(
                (s) =>
                  `${s.title}: ${fmtPct(s.effectPct)} (szac. ok. ${s.prevented ?? "—"} unikniętych zdarzeń/rok; baza: ${s.basis}; źródło: ${s.prior?.source ?? "lokalne"})`,
              ),
            },
          ],
          sources: [
            "Smart City Poznań (dane otwarte 2019–2026)",
            "Biblioteka efektów CMF: FHWA, Grundy et al. (BMJ 2009), Beyer & Ker (Cochrane), Elvik (AAP)",
            "Syntetyczny rejestr zmian infrastruktury oraz zanonimizowane agregaty SOR (demo)",
          ],
          limitations: [
            "Rejestr inwestycji oraz przypadki SOR mają charakter syntetyczny (demonstracja mechanizmu obliczeniowego).",
            "Wskaźniki symulatora CMF są parametrem ilustracyjnym — nie stanowią zwalidowanej prognozy dla konkretnego skrzyżowania.",
          ],
        },
      };
      const res = await fetch("/api/impact/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw Error("Nie udało się wygenerować pliku.");
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = href;
      a.download = `RADAR-IMPACT-POZ-2026.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 5000);
      toast.success(`Pobrano raport ${format.toUpperCase()}`, a.download);
    } catch (e) {
      toast.error("Błąd eksportu", e instanceof Error ? e.message : "");
    } finally {
      setExporting(null);
    }
  }

  const syntheticSor = sets.find((dataset) => dataset.id === ds)?.mode === "synthetic";
  const datasetLabel = (dataset: Dataset) => municipalLayout
    ? dataset.name.replace(/\s*·\s*demo z miejscami\s*\(pitch\)/i, " · dane syntetyczne")
      .replace(/\s*\(demo\)/ig, "")
    : dataset.name;

  return (
    <div className={`impShell ${municipalLayout ? "impactMunicipal" : ""} ${highContrast ? "v2Contrast" : ""}`}>
      {/* EXECUTIVE POZNAŃ TOP BAR */}
      <header className={`v2Topbar ${municipalLayout ? "impactTopbar" : ""}`}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          {!municipalLayout && (
            <Link href="/" className="v2BtnTop" style={{ textDecoration: "none" }}>
              <ArrowLeft size={13} /> Panel operacyjny BRD
            </Link>
          )}
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <strong style={{ fontSize: "1.04rem", letterSpacing: "-0.02em" }}>
              POZnan<span style={{ color: "#ffd54f" }}>*</span>
            </strong>
            <span style={{ fontSize: "0.82rem", fontWeight: 600 }}>
              {municipalLayout ? "Smart City · RADAR Impact" : "RADAR Impact"}
            </span>
            {!municipalLayout && <span style={{ fontSize: "0.75rem", opacity: 0.8 }}>· Moduł strategiczny</span>}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {!municipalLayout && (
          <span
            className="mono"
            style={{
              fontSize: "0.71rem",
              padding: "3px 9px",
              borderRadius: 4,
              background: "rgba(255, 213, 79, 0.2)",
              border: "1px solid rgba(255, 213, 79, 0.55)",
              color: "#fff8db",
            }}
          >
            PROTOTYP · DANE SYNTETYCZNE (DEMO)
          </span>
          )}
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Database size={13} color="rgba(255,255,255,0.8)" />
            <select
              aria-label="Zbiór SOR"
              value={ds}
              style={{
                height: 30,
                padding: "0 8px",
                borderRadius: 4,
                fontSize: "0.76rem",
                border: "1px solid rgba(255,255,255,0.35)",
                background: "rgba(255,255,255,0.14)",
                color: "#ffffff",
                maxWidth: 210,
              }}
              onChange={(e) => setDs(e.target.value)}
            >
              {!sets.length && <option value="" style={{ color: "#0f253c" }}>Brak zbiorów</option>}
              {sets.map((d) => (
                <option key={d.id} value={d.id} style={{ color: "#0f253c" }}>
                  {datasetLabel(d)}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="v2BtnTop"
            onClick={() => setHighContrast((c) => !c)}
          >
            <Contrast size={13} /> WCAG
          </button>
          {municipalLayout && (
            <Link href="/" className="v2BtnTop impactPanelLink">
              <ArrowLeft size={13} /> Panel BRD
            </Link>
          )}
        </div>
      </header>

      {/* FULL-WIDTH 4-SECTION STRATEGIC NAV */}
      <nav className="impNavBar" aria-label="Sekcje RADAR Impact">
        <div className={municipalLayout ? "v2Tabs impactTabs" : "impNavInner"}>
          {[
            { id: "overview" as const, num: "01", name: "Przegląd strategiczny", icon: BarChart3 },
            { id: "history" as const, num: "02", name: "Historia inwestycji", icon: History },
            { id: "simulator" as const, num: "03", name: "Symulator scenariuszy", icon: Sliders },
            { id: "report" as const, num: "04", name: "Raport strategiczny", icon: FileText },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              className={municipalLayout ? `v2Tab ${section === s.id ? "v2TabActive" : ""}` : `impNavBtn ${section === s.id ? "impNavBtnActive" : ""}`}
              onClick={() => setSection(s.id)}
            >
              {!municipalLayout && (
                <>
                  <span className="mono" style={{ fontSize: "0.74rem", opacity: 0.7 }}>{s.num}</span>
                  <s.icon size={15} />
                </>
              )}
              <span>{s.name}</span>
            </button>
          ))}
        </div>
      </nav>

      {/* FULL-WIDTH EXECUTIVE CANVAS */}
      <main className="impMain">
        {/* Transparent synthetic data & methodology banner */}
        {municipalLayout ? (
          <section className="impactDataNote" aria-label="Zakres danych">
            <strong>Zakres danych</strong>
            <p>
              Publiczne zgłoszenia Smart City · syntetyczny rejestr inwestycji
              {syntheticSor && " · syntetyczny zbiór SOR"}.
              Wyniki symulacji mają charakter ilustracyjny.
            </p>
          </section>
        ) : (
        <div className="impNoticeBar">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle size={15} />
            <strong>Jawne oznaczenie danych:</strong> zgłoszenia Smart City są publicznymi danymi
            Poznania (2019–2026), natomiast rejestr inwestycji (160 zmian) i zbiór SOR są{" "}
            <strong>syntetyczne (demo)</strong>. Symulacje CMF mają charakter ilustracyjny i nie są
            zwalidowaną prognozą.
          </span>
          <span className="mono" style={{ fontSize: "0.72rem" }}>
            Źródło obliczeń: /api/v1/effects/*
          </span>
        </div>
        )}

        {/* ============================================================
            SECTION 01 · PRZEGLĄD STRATEGICZNY
            ============================================================ */}
        {section === "overview" && (
          <div className="stageEnter">
            <div className="impKpiRow">
              <div className="impKpiCell">
                <div style={{ fontSize: "0.78rem", color: "#5f7488", fontWeight: 600 }}>
                  Ocenione inwestycje (Hauer)
                </div>
                <div className="mono" style={{ fontSize: "2rem", fontWeight: 700, marginTop: 6 }}>
                  {fmt(evaluatedChanges.length)}
                </div>
                <div style={{ fontSize: "0.75rem", color: "#5f7488", marginTop: 4 }}>
                  z {fmt(changes.length)} w rejestrze syntetycznym
                </div>
              </div>

              <div className="impKpiCell">
                <div style={{ fontSize: "0.78rem", color: "#5f7488", fontWeight: 600 }}>
                  Potwierdzony spadek zdarzeń
                </div>
                <div
                  className="mono"
                  style={{ fontSize: "2rem", fontWeight: 700, marginTop: 6, color: "var(--pzn-green)" }}
                >
                  {fmt(helpedChanges.length)}
                </div>
                <div style={{ fontSize: "0.75rem", color: "#5f7488", marginTop: 4 }}>
                  werdykt „pomogło” (95% CI &lt; 0)
                </div>
              </div>

              <div className="impKpiCell">
                <div style={{ fontSize: "0.78rem", color: "#5f7488", fontWeight: 600 }}>
                  Skupiska miejskie (Smart City)
                </div>
                <div
                  className="mono"
                  style={{ fontSize: "2rem", fontWeight: 700, marginTop: 6, color: "var(--pzn-blue)" }}
                >
                  {fmt(citySummary?.clusters)}
                </div>
                <div style={{ fontSize: "0.75rem", color: "#5f7488", marginTop: 4 }}>
                  z {fmt(citySummary?.total)} zgłoszeń publicznych
                </div>
              </div>

              <div className="impKpiCell">
                <div style={{ fontSize: "0.78rem", color: "#5f7488", fontWeight: 600 }}>
                  {municipalLayout ? "Przypadki SOR" : "Obciążenie urazowe SOR (demo)"}
                </div>
                <div
                  className="mono"
                  style={{ fontSize: "2rem", fontWeight: 700, marginTop: 6, color: "var(--pzn-red)" }}
                >
                  {fmt(sorSummary?.case_count)}
                </div>
                <div style={{ fontSize: "0.75rem", color: "#5f7488", marginTop: 4 }}>
                  potwierdzone urazy: {fmt(sorSummary?.confirmed_injury_case_count)}
                </div>
              </div>
            </div>

            <div className="grid12">
              {/* LEFT: Medical SOR Burden Analysis */}
              <section className="impPanel col7">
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
                  <div>
                    <h2 style={{ fontSize: "1.06rem", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 7 }}>
                      <Activity size={16} color="var(--pzn-blue)" /> Analiza danych medycznych SOR
                    </h2>
                    <div style={{ fontSize: "0.76rem", color: "#5f7488", marginTop: 2 }}>
                      Zagregowana struktura kliniczna (bez danych osobowych · RODO)
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    {[
                      ["injury", "Urazy"],
                      ["vehicle", "Pojazd"],
                      ["mechanism", "Mechanizm"],
                    ].map(([k, n]) => (
                      <button
                        key={k}
                        type="button"
                        className={`v2Btn ${medGroup === k ? "v2BtnSolid" : ""}`}
                        onClick={() => setMedGroup(k as "injury" | "vehicle" | "mechanism")}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ width: "100%", height: 270 }}>
                  {breakdown.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={breakdown.map((b) => ({
                          name: label(b.key) + (b.assertion ? ` · ${label(b.assertion)}` : ""),
                          count: b.count,
                          assertion: b.assertion,
                        }))}
                        layout="vertical"
                        margin={{ top: 0, right: 24, left: 6, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="2 2" stroke="#d7e1ea" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 11, fill: "#4f6478", fontFamily: "var(--font-mono)" }} axisLine={{ stroke: "#d7e1ea" }} tickLine={false} />
                        <YAxis type="category" dataKey="name" width={165} tick={{ fontSize: 12, fill: "#0f253c" }} axisLine={false} tickLine={false} />
                        <Tooltip
                          contentStyle={{ background: "#0f253c", border: 0, color: "#fff", fontSize: 12 }}
                          formatter={(v) => [`${v} przypadków`, "SOR"]}
                        />
                        <Bar dataKey="count" barSize={20} radius={[0, 3, 3, 0]}>
                          {breakdown.map((b, i) => (
                            <Cell
                              key={i}
                              fill={
                                b.assertion === "excluded"
                                  ? "#cbd5e1"
                                  : b.assertion === "suspected"
                                    ? "#d97706"
                                    : b.key === "head_injury" || b.key === "fracture"
                                      ? "#d32f2f"
                                      : "#005ca9"
                              }
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <p style={{ color: "#5f7488", paddingTop: 40 }}>
                      Brak rozkładu SOR dla wybranego zbioru.
                    </p>
                  )}
                </div>

                {effStats && (
                  <div
                    style={{
                      marginTop: 14,
                      paddingTop: 12,
                      borderTop: "1px solid var(--pzn-border)",
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.78rem",
                      color: "#4f6478",
                      flexWrap: "wrap",
                      gap: 10,
                    }}
                  >
                    <span>
                      Ekstrakcja medyczna (Reguły + Bielik PCSS):{" "}
                      <strong className="mono">{effStats.pcss_avoided_pct?.toFixed(0) ?? "—"}%</strong>{" "}
                      bez pełnego wywołania LLM
                    </span>
                    <span className="mono">
                      śr. {fmt(effStats.tokens?.avg_per_case)} tok./przypadek
                    </span>
                  </div>
                )}
              </section>

              {/* RIGHT: Priority Intervention Corridors + Top Proven Investments */}
              <div className="col5" style={{ display: "grid", gap: 16 }}>
                <section className="impPanel">
                  <h2 style={{ fontSize: "1.02rem", fontWeight: 700, marginBottom: 10 }}>
                    Lokalizacje priorytetowe do interwencji
                  </h2>
                  <table className="dataTable" style={{ fontSize: "0.82rem" }}>
                    <thead>
                      <tr>
                        <th>Miejsce / Osiedle</th>
                        <th>Zgłoszenia</th>
                        <th>SOR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clusters.slice(0, 5).map((c) => (
                        <tr key={c.id}>
                          <td>
                            <strong>{c.address ?? "Poznań"}</strong>
                            <div style={{ fontSize: "0.72rem", color: "#5f7488" }}>{c.district}</div>
                          </td>
                          <td className="mono" style={{ fontWeight: 600 }}>{fmt(c.report_count)}</td>
                          <td>
                            {sorCount(c.sor_cases) > 0 ? (
                              <span className="v2Tag v2TagRed">{sorCount(c.sor_cases)} SOR</span>
                            ) : (
                              <span className="mono" style={{ color: "#6b7f94" }}>0</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>

                <section className="impPanel">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                    <h2 style={{ fontSize: "1.02rem", fontWeight: 700 }}>
                      Najskuteczniejsze zmiany historyczne
                    </h2>
                    <button
                      type="button"
                      className="v2Btn"
                      onClick={() => setSection("history")}
                    >
                      Wszystkie →
                    </button>
                  </div>
                  <div style={{ display: "grid", gap: 6 }}>
                    {helpedChanges.slice(0, 4).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="v2Row"
                        style={{ padding: "9px 10px", border: "1px solid var(--pzn-border)", borderRadius: 4 }}
                        onClick={() => {
                          setSelectedChangeId(c.id);
                          setSection("history");
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 650, fontSize: "0.83rem" }}>{c.street}</div>
                          <div style={{ fontSize: "0.73rem", color: "#5f7488" }}>{c.title}</div>
                        </div>
                        <span className="mono" style={{ fontWeight: 700, color: "var(--pzn-green)" }}>
                          {fmtPct(c.effect_pct)}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================
            SECTION 02 · HISTORIA INWESTYCJI (BEFORE / AFTER)
            ============================================================ */}
        {section === "history" && (
          <div className="stageEnter" style={{ display: "grid", gap: 18 }}>
            <section className="impPanel">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                  marginBottom: 16,
                }}
              >
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {[
                    ["all", `Wszystkie (${changes.length})`],
                    ["pomogło", `Pomogło (${helpedChanges.length})`],
                    ["brak pewnego efektu", "Brak pewnego efektu"],
                    ["pogorszyło", "Pogorszyło"],
                  ].map(([v, n]) => (
                    <button
                      key={v}
                      type="button"
                      className={`v2Btn ${verdictFilter === v ? "v2BtnSolid" : ""}`}
                      onClick={() => setVerdictFilter(v)}
                    >
                      {n}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Wybierz inwestycję"
                  value={selectedChangeId}
                  style={{ minWidth: 320, maxWidth: "100%", height: 34, fontSize: "0.83rem", fontWeight: 600 }}
                  onChange={(e) => setSelectedChangeId(e.target.value)}
                >
                  {filteredChanges.slice(0, 80).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.street} — {c.title} ({c.verdict}
                      {c.effect_pct != null ? `, ${fmtPct(c.effect_pct)}` : ""})
                    </option>
                  ))}
                </select>
              </div>

              {changeDetail && (
                <div className="grid12">
                  {/* Wide Before / After LineChart */}
                  <div className="col8">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <h2 style={{ fontSize: "1.14rem", fontWeight: 700 }}>
                          {changeDetail.street} — {changeDetail.title}
                        </h2>
                        <div style={{ fontSize: "0.78rem", color: "#5f7488" }}>
                          Okres budowy: <span className="mono">{changeDetail.started} → {changeDetail.finished}</span> ·
                          Okno oceny: <span className="mono">{changeDetail.window_months ?? "—"} mies.</span> przed i po
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 14, fontSize: "0.75rem", color: "#4f6478" }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <span style={{ width: 14, height: 3, background: "#005ca9", display: "inline-block" }} />
                          Obszar inwestycji
                        </span>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <span style={{ width: 14, borderTop: "2px dashed #94a3b8", display: "inline-block" }} />
                          Grupa porównawcza (reszta miasta)
                        </span>
                      </div>
                    </div>

                    <div style={{ width: "100%", height: 310 }}>
                      {historyChartData.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={historyChartData} margin={{ top: 18, right: 18, left: -14, bottom: 4 }}>
                            <CartesianGrid strokeDasharray="2 2" stroke="#d7e1ea" vertical={false} />
                            <XAxis
                              dataKey="month"
                              tick={{ fontSize: 11, fill: "#5f7488", fontFamily: "var(--font-mono)" }}
                              axisLine={{ stroke: "#d7e1ea" }}
                              tickLine={false}
                            />
                            <YAxis
                              tick={{ fontSize: 11, fill: "#5f7488", fontFamily: "var(--font-mono)" }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <Tooltip
                              contentStyle={{ background: "#0f253c", border: 0, color: "#fff", fontSize: 12 }}
                              formatter={(v, name) => [
                                v,
                                name === "site" ? "Obszar inwestycji" : "Grupa porównawcza (skal.)",
                              ]}
                            />
                            {firstAfterMonth && lastMonth && (
                              <ReferenceArea x1={firstAfterMonth} x2={lastMonth} fill="#1b7f4b" fillOpacity={0.07} />
                            )}
                            {firstBuildMonth && (
                              <ReferenceLine
                                x={firstBuildMonth}
                                stroke="#d97706"
                                strokeDasharray="4 3"
                                strokeWidth={2}
                                label={{ value: "Inwestycja", position: "top", fill: "#b45309", fontSize: 11, fontWeight: 700 }}
                              />
                            )}
                            <Line type="monotone" dataKey="comparison" stroke="#94a3b8" strokeWidth={2} strokeDasharray="5 5" dot={false} />
                            <Line type="monotone" dataKey="site" stroke="#005ca9" strokeWidth={3} dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      ) : (
                        <div style={{ padding: 48, textAlign: "center", color: "#5f7488" }}>
                          Brak wystarczającego okna czasowego do wyznaczenia serii przed/po ({changeDetail.reason}).
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Metrics + Clinical Mechanism Context */}
                  <div className="col4" style={{ display: "grid", gap: 12, alignContent: "start" }}>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        border: "1px solid var(--pzn-border)",
                        borderRadius: 4,
                      }}
                    >
                      <div style={{ padding: 12, borderRight: "1px solid var(--pzn-border)", borderBottom: "1px solid var(--pzn-border)" }}>
                        <div style={{ fontSize: "0.73rem", color: "#5f7488" }}>Przed zmianą</div>
                        <div className="mono" style={{ fontSize: "1.6rem", fontWeight: 700 }}>
                          {changeDetail.before ?? "—"}
                        </div>
                      </div>
                      <div style={{ padding: 12, borderBottom: "1px solid var(--pzn-border)" }}>
                        <div style={{ fontSize: "0.73rem", color: "#5f7488" }}>Po zmianie</div>
                        <div
                          className="mono"
                          style={{
                            fontSize: "1.6rem",
                            fontWeight: 700,
                            color: changeDetail.verdict === "pomogło" ? "var(--pzn-green)" : "var(--pzn-navy)",
                          }}
                        >
                          {changeDetail.after ?? "—"}
                        </div>
                      </div>
                      <div style={{ padding: 12, borderRight: "1px solid var(--pzn-border)" }}>
                        <div style={{ fontSize: "0.73rem", color: "#5f7488" }}>Efekt (Hauer)</div>
                        <div
                          className="mono"
                          style={{
                            fontSize: "1.5rem",
                            fontWeight: 700,
                            color: (changeDetail.effect_pct ?? 0) < 0 ? "var(--pzn-green)" : "var(--pzn-red)",
                          }}
                        >
                          {fmtPct(changeDetail.effect_pct)}
                        </div>
                      </div>
                      <div style={{ padding: 12 }}>
                        <div style={{ fontSize: "0.73rem", color: "#5f7488" }}>Werdykt</div>
                        <div style={{ fontWeight: 700, fontSize: "0.9rem", marginTop: 6 }}>
                          {changeDetail.verdict}
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        padding: 14,
                        border: "1px solid var(--pzn-border)",
                        borderRadius: 4,
                        background: "var(--pzn-bg)",
                        fontSize: "0.8rem",
                        lineHeight: 1.5,
                      }}
                    >
                      <div style={{ fontWeight: 700, color: "var(--pzn-blue)", marginBottom: 4 }}>
                        Kontekst medyczny (SOR)
                      </div>
                      <div>
                        {ACTION_MEDICAL_TARGET[changeDetail.type] ??
                          "Redukcja zdarzeń drogowych i urazów uczestników ruchu w strefie oddziaływania."}
                      </div>
                      {changeDetail.reason && (
                        <div style={{ marginTop: 8, color: "#4f6478" }}>{changeDetail.reason}</div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Scannable full-width history table */}
            <section className="impPanel">
              <h3 style={{ fontSize: "0.96rem", fontWeight: 700, marginBottom: 10 }}>
                Zestawienie ocenionych inwestycji (kliknij wiersz, aby otworzyć wykres)
              </h3>
              <div style={{ overflowX: "auto" }}>
                <table className="dataTable" style={{ fontSize: "0.83rem" }}>
                  <thead>
                    <tr>
                      <th>Ulica</th>
                      <th>Typ inwestycji</th>
                      <th>Realizacja</th>
                      <th>Przed</th>
                      <th>Po</th>
                      <th>Oczekiwano</th>
                      <th>Zmiana</th>
                      <th>Werdykt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredChanges.slice(0, 15).map((c) => (
                      <tr
                        key={c.id}
                        style={{
                          cursor: "pointer",
                          background: c.id === selectedChangeId ? "var(--pzn-blue-soft)" : undefined,
                        }}
                        onClick={() => setSelectedChangeId(c.id)}
                      >
                        <td><strong>{c.street}</strong></td>
                        <td>{c.title}</td>
                        <td className="mono" style={{ fontSize: "0.76rem" }}>{c.started} → {c.finished}</td>
                        <td className="mono">{c.before ?? "—"}</td>
                        <td className="mono">{c.after ?? "—"}</td>
                        <td className="mono">{c.expected_after ?? "—"}</td>
                        <td
                          className="mono"
                          style={{
                            fontWeight: 700,
                            color: (c.effect_pct ?? 0) < 0 ? "var(--pzn-green)" : (c.effect_pct ?? 0) > 0 ? "var(--pzn-red)" : undefined,
                          }}
                        >
                          {fmtPct(c.effect_pct)}
                        </td>
                        <td>
                          <span className={`v2Tag ${c.verdict === "pomogło" ? "v2TagSolid" : c.verdict === "pogorszyło" ? "v2TagRed" : ""}`}>
                            {c.verdict}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {changesMethod && (
                <p style={{ fontSize: "0.76rem", color: "#5f7488", marginTop: 12 }}>{changesMethod}</p>
              )}
            </section>
          </div>
        )}

        {/* ============================================================
            SECTION 03 · SYMULATOR SCENARIUSZY (MULTI-SCENARIO)
            ============================================================ */}
        {section === "simulator" && (
          <div className="stageEnter grid12">
            {/* LEFT CONTROLS (4 cols) */}
            <section className="impPanel col4" style={{ display: "grid", gap: 16, alignContent: "start" }}>
              <div>
                <h2 style={{ fontSize: "1.06rem", fontWeight: 700 }}>
                  Parametry symulacji
                </h2>
                <p style={{ fontSize: "0.78rem", color: "#5f7488", marginTop: 4 }}>
                  Wartości CMF pobierane na żywo z biblioteki efektów (`/effects/library`).
                </p>
              </div>

              <div>
                <div style={{ fontSize: "0.78rem", fontWeight: 700, marginBottom: 6 }}>
                  1. Klasa ulicy (OSM)
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                  {[
                    ["arteria", "Arteria"],
                    ["zbiorcza", "Zbiorcza"],
                    ["osiedlowa", "Osiedlowa"],
                  ].map(([k, n]) => (
                    <button
                      key={k}
                      type="button"
                      className={`v2Btn ${simStreet === k ? "v2BtnSolid" : ""}`}
                      onClick={() => setSimStreet(k)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", fontWeight: 700, marginBottom: 6 }}>
                  <span>2. Bazowa liczba zdarzeń / rok</span>
                  <span className="mono" style={{ color: "var(--pzn-blue)" }}>{baselineEvents} / rok</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={120}
                  step={2}
                  value={baselineEvents}
                  style={{ width: "100%", accentColor: "var(--pzn-blue)" }}
                  onChange={(e) => setBaselineEvents(Number(e.target.value))}
                />
              </div>

              <div>
                <div style={{ fontSize: "0.78rem", fontWeight: 700, marginBottom: 8 }}>
                  3. Wybierz do 3 scenariuszy do porównania
                </div>
                <div style={{ display: "grid", gap: 6 }}>
                  {simCatalog.map((item) => {
                    const checked = selectedScenarios.some((s) => s.action === item.action);
                    const pct = item.result ? Math.round((item.result.cmf - 1) * 100) : null;
                    return (
                      <label
                        key={item.action}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                          padding: "9px 11px",
                          borderRadius: 4,
                          border: checked ? "1.5px solid var(--pzn-blue)" : "1px solid var(--pzn-border)",
                          background: checked ? "var(--pzn-blue-soft)" : "#ffffff",
                          cursor: "pointer",
                          fontSize: "0.81rem",
                        }}
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSimAction(item.action)}
                          />
                          <strong>{item.title}</strong>
                        </span>
                        <span className="mono" style={{ fontWeight: 700, color: "var(--pzn-green)" }}>
                          {fmtPct(pct)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* RIGHT COMPARISON CHART + SCENARIO CARDS (8 cols) */}
            <div className="col8" style={{ display: "grid", gap: 16, alignContent: "start" }}>
              <section className="impPanel">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <h2 style={{ fontSize: "1.06rem", fontWeight: 700 }}>
                      Porównanie hipotetycznych scenariuszy (zdarzenia / rok)
                    </h2>
                    <div style={{ fontSize: "0.76rem", color: "#5f7488" }}>
                      Parametr ilustracyjny CMF — nie zwalidowana prognoza dla konkretnego skrzyżowania
                    </div>
                  </div>
                  <button
                    type="button"
                    className="v2Btn v2BtnSolid"
                    onClick={() => setSection("report")}
                  >
                    <Sparkles size={13} /> Przenieś do Raportu →
                  </button>
                </div>

                <div style={{ width: "100%", height: 270 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={simChartData} margin={{ top: 10, right: 18, left: -12, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="2 2" stroke="#d7e1ea" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#0f253c" }} axisLine={{ stroke: "#d7e1ea" }} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: "#5f7488", fontFamily: "var(--font-mono)" }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{ background: "#0f253c", border: 0, color: "#fff", fontSize: 12 }}
                        formatter={(v) => [`${v} zdarzeń / rok`, "Scenariusz"]}
                      />
                      <Bar dataKey="events" barSize={44} radius={[3, 3, 0, 0]}>
                        {simChartData.map((d, i) => (
                          <Cell key={i} fill={d.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 14 }}>
                {selectedScenarios.map((s) => (
                  <div key={s.action} className="impPanel" style={{ display: "grid", gap: 8 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="v2Tag">baza: {s.basis}</span>
                      <span className="mono" style={{ fontSize: "0.72rem", color: "#5f7488" }}>
                        CMF {s.result?.cmf ?? "—"}
                      </span>
                    </div>
                    <strong style={{ fontSize: "0.9rem" }}>{s.title}</strong>
                    <div
                      className="mono"
                      style={{
                        fontSize: "1.65rem",
                        fontWeight: 700,
                        color: "var(--pzn-green)",
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <TrendingDown size={19} /> {fmtPct(s.effectPct)}
                    </div>
                    <div style={{ fontSize: "0.78rem", color: "#374b60" }}>
                      Hipotetycznie ok. <strong className="mono">{s.prevented ?? "—"}</strong> unikniętych zdarzeń / rok
                      {s.lowPct != null && s.highPct != null && (
                        <div className="mono" style={{ fontSize: "0.72rem", color: "#5f7488", marginTop: 2 }}>
                          95% CI: {fmtPct(s.lowPct)} do {fmtPct(s.highPct)}
                        </div>
                      )}
                    </div>
                    <div style={{ fontSize: "0.72rem", color: "#5f7488", borderTop: "1px solid var(--pzn-border)", paddingTop: 8 }}>
                      {s.prior?.source ?? "Wyłącznie lokalne dane"}
                      {s.local_changes > 0 ? ` · ${s.local_changes} ocen w Poznaniu` : ""}
                    </div>
                  </div>
                ))}
              </div>
              {libraryNote && (
                <div style={{ fontSize: "0.75rem", color: "#5f7488" }}>{libraryNote}</div>
              )}
            </div>
          </div>
        )}

        {/* ============================================================
            SECTION 04 · RAPORT STRATEGICZNY (BIELIK PCSS + PDF / DOCX)
            ============================================================ */}
        {section === "report" && (
          <div className="stageEnter" style={{ display: "grid", gap: 18 }}>
            <div
              className="impPanel"
              style={{
                maxWidth: 960,
                width: "100%",
                margin: "0 auto",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div>
                <strong style={{ fontSize: "0.92rem" }}>Generator raportu strategicznego</strong>
                <div style={{ fontSize: "0.75rem", color: "#5f7488" }}>
                  Silnik interpretacji: <span className="mono">{brief?.engine ?? "gotowy"}</span>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="v2Btn v2BtnSolid"
                  disabled={generatingBrief}
                  onClick={() => void generateBrief()}
                >
                  <Sparkles size={14} />{" "}
                  {generatingBrief ? "Generowanie (Bielik)…" : "Odśwież syntezę (Bielik PCSS)"}
                </button>
                <button
                  type="button"
                  className="v2Btn"
                  disabled={exporting !== null}
                  onClick={() => void exportReport("pdf")}
                >
                  <Download size={14} /> {exporting === "pdf" ? "PDF…" : "Pobierz PDF"}
                </button>
                <button
                  type="button"
                  className="v2Btn"
                  disabled={exporting !== null}
                  onClick={() => void exportReport("docx")}
                >
                  <Download size={14} /> {exporting === "docx" ? "DOCX…" : "Pobierz DOCX"}
                </button>
                <button type="button" className="v2Btn" onClick={() => window.print()}>
                  <Printer size={14} /> Drukuj
                </button>
              </div>
            </div>

            <article className="impReportSheet">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  paddingBottom: 14,
                  borderBottom: "1px solid var(--pzn-border)",
                  fontSize: "0.82rem",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <strong style={{ color: "var(--pzn-blue)" }}>URZĄD MIASTA POZNANIA · RADAR IMPACT</strong>
                  <div className="mono" style={{ fontSize: "0.76rem", color: "#5f7488", marginTop: 2 }}>
                    RADAR-IMPACT/POZ/2026/01 · {municipalLayout ? "REJESTR SYNTETYCZNY" : "DANE SYNTETYCZNE (DEMO)"}
                  </div>
                </div>
                <div className="mono" style={{ color: "#5f7488" }}>
                  Poznań, {new Date().toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" })}
                </div>
              </div>

              <h1 style={{ fontSize: "1.55rem", fontWeight: 700, margin: "18px 0 12px" }}>
                Raport strategiczny: skuteczność inwestycji i scenariusze poprawy BRD
              </h1>

              <h2 style={{ fontSize: "0.96rem", fontWeight: 700, color: "var(--pzn-blue)", marginTop: 18, marginBottom: 8 }}>
                1. Synteza dla kadry zarządzającej
              </h2>
              <div style={{ display: "grid", gap: 10, lineHeight: 1.65, fontSize: "0.91rem" }}>
                {(brief?.paragraphs ?? ["Trwa generowanie podsumowania…"]).map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>

              <h2 style={{ fontSize: "0.96rem", fontWeight: 700, color: "var(--pzn-blue)", marginTop: 22, marginBottom: 8 }}>
                2. Zestawienie wskaźników medycznych i miejskich
              </h2>
              <table className="dataTable" style={{ fontSize: "0.84rem" }}>
                <tbody>
                  <tr>
                    <td>Zgłoszenia Smart City Poznań (2019–2026)</td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {fmt(citySummary?.total)} (transportowe: {fmt(citySummary?.transport)}, skupiska: {fmt(citySummary?.clusters)})
                    </td>
                  </tr>
                  <tr>
                    <td>Aktywny zbiór SOR (dane syntetyczne)</td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {fmt(sorSummary?.case_count)} przypadków (potwierdzone urazy: {fmt(sorSummary?.confirmed_injury_case_count)})
                    </td>
                  </tr>
                  <tr>
                    <td>Ocenione inwestycje historyczne (Hauer)</td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {evaluatedChanges.length} (potwierdzona poprawa: {helpedChanges.length})
                    </td>
                  </tr>
                  {changeDetail && (
                    <tr>
                      <td>Wyróżniona inwestycja przed/po</td>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {changeDetail.street} · {changeDetail.title} ({fmtPct(changeDetail.effect_pct)}, {changeDetail.verdict})
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>

              <h2 style={{ fontSize: "0.96rem", fontWeight: 700, color: "var(--pzn-blue)", marginTop: 22, marginBottom: 8 }}>
                3. Porównanie hipotetycznych scenariuszy (baza: {baselineEvents} zdarzeń/rok, ulica {simStreet})
              </h2>
              <table className="dataTable" style={{ fontSize: "0.84rem" }}>
                <thead>
                  <tr>
                    <th>Działanie</th>
                    <th>Szac. zmiana (CMF)</th>
                    <th>Uniknięte / rok</th>
                    <th>Baza dowodowa</th>
                    <th>Źródło</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedScenarios.map((s) => (
                    <tr key={s.action}>
                      <td><strong>{s.title}</strong></td>
                      <td className="mono" style={{ fontWeight: 700, color: "var(--pzn-green)" }}>
                        {fmtPct(s.effectPct)}
                      </td>
                      <td className="mono">{s.prevented ?? "—"}</td>
                      <td>{s.basis}</td>
                      <td style={{ fontSize: "0.76rem", color: "#5f7488" }}>
                        {s.prior?.source ?? "Lokalne oceny"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div
                style={{
                  marginTop: 22,
                  padding: "14px 16px",
                  borderLeft: "4px solid var(--pzn-amber)",
                  background: "#fff8ed",
                  fontSize: "0.81rem",
                  lineHeight: 1.55,
                  color: "#7c3d0c",
                }}
              >
                <strong>4. Źródła, ograniczenia i zastrzeżenia metodologiczne:</strong>
                <ul style={{ margin: "6px 0 0 18px", padding: 0 }}>
                  <li>
                    Obliczenia przed/po (metoda Hauera z grupą porównawczą) oraz wartości CMF są
                    wykonywane deterministycznie w Pythonie (`/api/v1/effects/*`), a model Bielik
                    PCSS służy wyłącznie do syntezy opisowej wyników.
                  </li>
                  <li>
                    Rejestr 160 zmian infrastruktury oraz przypadki medyczne SOR są danymi{" "}
                    <strong>{municipalLayout ? "syntetycznymi" : "syntetycznymi (demo)"}</strong> — wymagają podmiany na zweryfikowane
                    rejestry miejskie i szpitalne przed wdrożeniem produkcyjnym.
                  </li>
                  <li>
                    Symulator przedstawia ilustracyjne parametry redukcji z literatury (FHWA, BMJ
                    2009, Cochrane, Elvik) łączone z ocenami lokalnymi — nie stanowi zwalidowanej
                    prognozy dla pojedynczego skrzyżowania.
                  </li>
                </ul>
              </div>
            </article>
          </div>
        )}
      </main>
    </div>
  );
}
