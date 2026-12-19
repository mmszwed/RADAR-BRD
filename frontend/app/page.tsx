"use client";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  Contrast,
  Database,
  Download,
  FileText,
  Printer,
  RefreshCw,
  SlidersHorizontal,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  client,
  label,
  loadPages,
  request,
  type Dataset,
  type List,
  type Review,
  type Summary,
} from "../components/api";
import type { InboxDoc, InboxItem, InboxPassport } from "../components/Inbox";
import type { Effectiveness } from "../components/ExtractionStats";
import { EffectsLab } from "../components/EffectsLab";
import { Moderation } from "../components/Moderation";
import { Modal } from "../components/ui/Modal";
import { useToast } from "../components/ui/ToastProvider";

const V2SpatialMap = dynamic(() => import("../components/V2SpatialMap"), {
  ssr: false,
  loading: () => (
    <div style={{ flex: 1, display: "grid", placeItems: "center", color: "#4f6478" }}>
      Wczytywanie mapy OpenStreetMap…
    </div>
  ),
});

type Tab = "inbox" | "effects" | "stats" | "letter" | "sor";
type Breakdown = { key: string; count: number; assertion?: string };
type CityCluster = {
  id: string;
  problem_code: string;
  report_count: number;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  district: string | null;
  sor_cases: unknown;
};

const fmt = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pl-PL");

const statusLabel: Record<string, string> = {
  new: "Nowa",
  approved: "Zatwierdzona",
  rejected: "Odrzucona",
};

const sorCount = (v: unknown) =>
  Array.isArray(v) ? v.length : typeof v === "number" ? v : 0;

function highlightQuotes(text: string, quotes: string[]): ReactNode {
  if (!quotes.length) return text;
  const escaped = quotes
    .filter((q) => q && q.length >= 4)
    .map((q) => q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!escaped.length) return text;
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  return text.split(regex).map((part, idx) =>
    escaped.some((e) => new RegExp(`^${e}$`, "i").test(part)) ? (
      <mark key={idx} className="hlQuote">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

export default function DashboardPage() {
  const toast = useToast();
  const [token, setToken] = useState("demo-officer");
  const api = useMemo(() => client(token), [token]);
  const writable = token === "demo-officer" || token === "demo-manager";
  const analyst = token === "demo-analyst" || token === "demo-manager";

  const [highContrast, setHighContrast] = useState(false);
  const [tab, setTab] = useState<Tab>("inbox");
  const [kind, setKind] = useState<"request" | "defect">("request");

  // Real datasets loaded from GET /datasets (UUID-safe for FastAPI!)
  const [sets, setSets] = useState<Dataset[]>([]);
  const [ds, setDs] = useState("");

  const [items, setItems] = useState<InboxItem[]>([]);
  const [counts, setCounts] = useState({ request: 0, defect: 0 });
  const [passport, setPassport] = useState<InboxPassport | null>(null);
  const [doc, setDoc] = useState<InboxDoc | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);

  const [picked, setPicked] = useState<string[]>([]);
  const [serial, setSerial] = useState(0);
  const [busy, setBusy] = useState(false);

  const [citySummary, setCitySummary] = useState<{
    total: number;
    clusters: number;
    problem_labels?: Record<string, string>;
  } | null>(null);
  const [topClusters, setTopClusters] = useState<CityCluster[]>([]);
  const [sorSummary, setSorSummary] = useState<Summary | null>(null);
  const [group, setGroup] = useState("vehicle");
  const [breakdown, setBreakdown] = useState<Breakdown[]>([]);
  const [eff, setEff] = useState<Effectiveness | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);

  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lon: number;
    label: string;
    problem?: string;
  } | null>(null);

  const [decisionModal, setDecisionModal] = useState<"approved" | "rejected" | null>(null);
  const [reason, setReason] = useState("");
  const [thOpen, setThOpen] = useState(false);
  const [th, setTh] = useState({ dm: "10", rm: "25", rs: "1" });
  const [sorSub, setSorSub] = useState<"ai" | "notes" | "moderation">("ai");

  useEffect(() => {
    const saved = sessionStorage.getItem("radar-role");
    if (saved?.startsWith("demo-")) setToken(saved);
  }, []);

  // 1. Load real datasets (UUIDs) + city summary + inbox counts
  useEffect(() => {
    let active = true;
    Promise.all([
      loadPages<Dataset>(api, "/datasets?", Infinity).catch(() => ({ items: [] as Dataset[] })),
      api<{ total: number; clusters: number; problem_labels?: Record<string, string> }>(
        "/city/reports/summary",
      ).catch(() => null),
      api<{ total: number }>("/inbox?kind=request").catch(() => ({ total: 0 })),
      api<{ total: number }>("/inbox?kind=defect").catch(() => ({ total: 0 })),
      api<{
        thresholds: {
          defect: { min_reports: number };
          request: { min_reports: number; min_sor_cases: number };
        };
      }>("/inbox/settings").catch(() => null),
    ]).then(([dsList, cs, rc, dc, settings]) => {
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
      setCounts({ request: rc.total, defect: dc.total });
      if (settings?.thresholds) {
        setTh({
          dm: String(settings.thresholds.defect.min_reports),
          rm: String(settings.thresholds.request.min_reports),
          rs: String(settings.thresholds.request.min_sor_cases),
        });
      }
    });
    return () => {
      active = false;
    };
  }, [api, serial]);

  // 2. Load dataset-scoped SOR summary, breakdown, clusters, effectiveness & reviews ONLY when real UUID `ds` exists
  useEffect(() => {
    let active = true;
    if (!ds) {
      setSorSummary(null);
      setBreakdown([]);
      setEff(null);
      setReviews([]);
      return;
    }
    const enc = encodeURIComponent(ds);
    Promise.all([
      api<Summary>(`/analytics/summary?dataset_id=${enc}`).catch(() => null),
      api<{ items: CityCluster[] }>(`/city/clusters?dataset_id=${enc}&limit=10`).catch(() => ({
        items: [] as CityCluster[],
      })),
      api<Effectiveness>(`/review/effectiveness?dataset_id=${enc}`).catch(() => null),
      api<List<Review>>(`/review?dataset_id=${enc}`).catch(() => ({ items: [] as Review[] })),
    ]).then(([ss, cl, ef, rv]) => {
      if (!active) return;
      setSorSummary(ss);
      setTopClusters(cl.items);
      setEff(ef);
      setReviews(rv.items);
    });
    return () => {
      active = false;
    };
  }, [api, ds, serial]);

  useEffect(() => {
    if (!ds) return;
    let active = true;
    api<List<Breakdown>>(
      `/analytics/breakdown?dataset_id=${encodeURIComponent(ds)}&group_by=${group}`,
    )
      .then((r) => active && setBreakdown(r.items))
      .catch(() => active && setBreakdown([]));
    return () => {
      active = false;
    };
  }, [api, ds, group]);

  // 3. Load document from dedicated GET /inbox/{id}/document endpoint (required by real FastAPI!)
  const loadDocument = useCallback(
    async (id: string, embedded?: InboxDoc | null) => {
      if (embedded) {
        setDoc(embedded);
        return;
      }
      setLoadingDoc(true);
      try {
        const fetched = await api<InboxDoc>(`/inbox/${id}/document`);
        setDoc(fetched);
      } catch {
        setDoc(null);
      } finally {
        setLoadingDoc(false);
      }
    },
    [api],
  );

  const selectCase = useCallback(
    async (id: string, fly = true) => {
      try {
        const p = await api<InboxPassport>("/inbox/" + id);
        setPassport(p);
        void loadDocument(p.id, p.document);
        if (fly && p.latitude && p.longitude) {
          setFocusTarget({
            lat: p.latitude,
            lon: p.longitude,
            label: p.address ?? p.title,
            problem: p.problem_code ?? "DZIURA",
          });
        }
      } catch (e) {
        toast.error("Błąd wczytywania sprawy", e instanceof Error ? e.message : "");
      }
    },
    [api, toast, loadDocument],
  );

  useEffect(() => {
    let active = true;
    api<{ items: InboxItem[] }>("/inbox?kind=" + kind)
      .then((r) => {
        if (!active) return;
        setItems(r.items);
        if (r.items.length > 0) {
          setPassport((curr) => {
            if (curr && r.items.some((x) => x.id === curr.id)) return curr;
            void selectCase(r.items[0].id, false);
            return curr;
          });
        } else {
          setPassport(null);
          setDoc(null);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, kind, serial, selectCase]);

  async function decide(status: "approved" | "rejected", text: string) {
    if (!passport) return;
    setBusy(true);
    try {
      const updated = await api<InboxPassport>(`/inbox/${passport.id}/decision`, "POST", {
        status,
        reason: text,
      });
      setPassport(updated);
      void loadDocument(updated.id, updated.document);
      setItems((prev) =>
        prev.map((x) => (x.id === updated.id ? { ...x, status: updated.status } : x)),
      );
      setDecisionModal(null);
      setReason("");
      toast.success(
        status === "approved" ? "Sprawa zatwierdzona" : "Sprawa odrzucona",
        updated.address ?? updated.title,
      );
      setSerial((s) => s + 1);
    } catch (e) {
      toast.error("Błąd decyzji", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  async function approveBatch() {
    setBusy(true);
    try {
      const r = await api<{ approved: string[] }>("/inbox/approve-batch", "POST", {
        ids: picked,
        confirmed: true,
      });
      setPicked([]);
      toast.success(`Zatwierdzono zbiorczo ${r.approved.length} usterek`);
      setSerial((s) => s + 1);
    } catch (e) {
      toast.error("Błąd zatwierdzania", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  async function rebuildInbox() {
    setBusy(true);
    try {
      const r = await api<{ defects: number; requests: number; updated: number }>(
        "/inbox/rebuild" + (ds ? `?dataset_id=${encodeURIComponent(ds)}` : ""),
        "POST",
      );
      toast.success("Skrzynka odświeżona", `Wnioski: ${r.requests} · Usterki: ${r.defects}`);
      setSerial((s) => s + 1);
    } catch (e) {
      toast.error("Błąd odświeżania", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  async function saveThresholds() {
    const nums = [th.dm, th.rm, th.rs].map((v) => (v.trim() === "" ? NaN : Number(v)));
    if (nums.some((n) => !Number.isInteger(n) || n < 0)) {
      toast.warning("Niepoprawne progi", "Wpisz liczby całkowite nieujemne.");
      return;
    }
    setBusy(true);
    try {
      await api("/inbox/settings", "PUT", {
        defect: { min_reports: nums[0] },
        request: { min_reports: nums[1], min_sor_cases: nums[2] },
      });
      await api(
        "/inbox/rebuild" + (ds ? `?dataset_id=${encodeURIComponent(ds)}` : ""),
        "POST",
      );
      setThOpen(false);
      toast.success("Progi zapisane", "Skrzynka została przeliczona.");
      setSerial((s) => s + 1);
    } catch (e) {
      toast.error("Błąd zapisu progów", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  async function downloadDoc(ext: "pdf" | "docx") {
    if (!passport) return;
    setBusy(true);
    try {
      const res = await request(token, `/inbox/${passport.id}/document.${ext}`);
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = href;
      a.download = `${(doc?.number ?? "pismo-" + passport.id.slice(0, 8)).replace(/[\\/:*?"<>|\s]+/g, "-")}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 5000);
      toast.success(`Pobrano ${ext.toUpperCase()}`, a.download);
    } catch (e) {
      toast.error("Błąd pobierania", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  async function runTask(task: () => Promise<void>) {
    setBusy(true);
    try {
      await task();
    } catch (e) {
      toast.error("Błąd operacji", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  const notReq = doc?.body.find((p) => p.toLowerCase().includes("nie wnioskujemy"));

  return (
    <div className={`v2Shell ${highContrast ? "v2Contrast" : ""}`}>
      {/* OFFICIAL POZNAŃ SMART CITY TOP BAR (#005CA9) */}
      <header className="v2Topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <strong style={{ fontSize: "1.02rem", letterSpacing: "-0.02em" }}>
              POZnan<span style={{ color: "#ffd54f" }}>*</span>
            </strong>
            <span style={{ fontSize: "0.78rem", opacity: 0.9 }}>Smart City · RADAR BRD</span>
          </div>
          <div className="v2StatStrip">
            <div className="v2StatCell">
              <span>Zgłoszenia</span>
              <strong className="mono">{fmt(citySummary?.total)}</strong>
            </div>
            <div className="v2StatCell">
              <span>Skupiska</span>
              <strong className="mono">{fmt(citySummary?.clusters)}</strong>
            </div>
            <div className="v2StatCell">
              <span>SOR</span>
              <strong className="mono">{fmt(sorSummary?.case_count)}</strong>
            </div>
            <div className="v2StatCell">
              <span>Sprawy</span>
              <strong className="mono">{counts.request + counts.defect}</strong>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            className="v2BtnTop"
            title="Przełącz wersję wysokiego kontrastu (WCAG)"
            onClick={() => setHighContrast((c) => !c)}
          >
            <Contrast size={13} /> WCAG
          </button>
          <select
            aria-label="Rola demonstracyjna"
            value={token}
            style={{
              height: 30,
              padding: "0 8px",
              borderRadius: 4,
              fontSize: "0.78rem",
              border: "1px solid rgba(255,255,255,0.35)",
              background: "rgba(255,255,255,0.14)",
              color: "#ffffff",
            }}
            onChange={(e) => {
              const v = e.target.value;
              setToken(v);
              sessionStorage.setItem("radar-role", v);
              toast.info(
                "Zmieniono uprawnienia",
                v === "demo-officer"
                  ? "Urzędnik"
                  : v === "demo-manager"
                    ? "Kierownik"
                    : "Analityk",
              );
            }}
          >
            <option value="demo-officer" style={{ color: "#0f253c" }}>Urzędnik</option>
            <option value="demo-analyst" style={{ color: "#0f253c" }}>Analityk</option>
            <option value="demo-manager" style={{ color: "#0f253c" }}>Kierownik</option>
          </select>
          <Link href="/mieszkancy" className="v2BtnTop" style={{ textDecoration: "none" }}>
            Portal mieszkańca <ArrowUpRight size={13} />
          </Link>
        </div>
      </header>

      {/* FULL-VIEWPORT SPLIT: LIVE OSM HEATMAP + SYNCHRONIZED OPERATIONAL PANEL */}
      <div className="v2Body">
        <V2SpatialMap
          api={api}
          datasetId={ds}
          focusTarget={focusTarget}
          onPointInspect={(lbl) => {
            const hit = items.find(
              (x) =>
                x.address && lbl.toLowerCase().includes(x.address.toLowerCase().split(" ")[0]),
            );
            if (hit) void selectCase(hit.id, false);
          }}
        />

        <aside className="v2Panel">
          <nav className="v2Tabs" aria-label="Panel roboczy">
            {[
              ["inbox", `Skrzynka (${counts.request + counts.defect})`],
              ["effects", "Inwestycje"],
              ["stats", "Statystyki"],
              ["letter", "Pismo A4"],
              ["sor", "Strefa SOR"],
            ].map(([id, name]) => (
              <button
                key={id}
                type="button"
                className={`v2Tab ${tab === id ? "v2TabActive" : ""}`}
                onClick={() => setTab(id as Tab)}
              >
                {name}
              </button>
            ))}
          </nav>

          <div className="v2Scroll">
            {/* TAB 1: SKRZYNKA */}
            {tab === "inbox" && (
              <div>
                <div
                  style={{
                    padding: "10px 16px",
                    borderBottom: "1px solid var(--pzn-border)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 6,
                    flexWrap: "wrap",
                    background: "var(--pzn-bg)",
                  }}
                >
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      className={`v2Btn ${kind === "request" ? "v2BtnSolid" : ""}`}
                      onClick={() => {
                        setKind("request");
                        setPicked([]);
                      }}
                    >
                      Wnioski ({counts.request})
                    </button>
                    <button
                      type="button"
                      className={`v2Btn ${kind === "defect" ? "v2BtnSolid" : ""}`}
                      onClick={() => {
                        setKind("defect");
                        setPicked([]);
                      }}
                    >
                      Usterki ({counts.defect})
                    </button>
                  </div>

                  <div style={{ display: "flex", gap: 6 }}>
                    {kind === "defect" && writable && picked.length > 0 && (
                      <button
                        type="button"
                        className="v2Btn v2BtnSolid"
                        disabled={busy}
                        onClick={() => void approveBatch()}
                      >
                        <Check size={13} /> Zatwierdź ({picked.length})
                      </button>
                    )}
                    <button
                      type="button"
                      className="v2Btn"
                      title="Progi tworzenia spraw"
                      onClick={() => setThOpen(true)}
                    >
                      <SlidersHorizontal size={13} />
                    </button>
                    <button
                      type="button"
                      className="v2Btn"
                      title="Odśwież skrzynkę"
                      disabled={busy}
                      onClick={() => void rebuildInbox()}
                    >
                      <RefreshCw size={13} />
                    </button>
                  </div>
                </div>

                <div>
                  {items.length === 0 ? (
                    <div style={{ padding: 28, textAlign: "center", color: "#5f7488", fontSize: "0.84rem" }}>
                      Brak spraw w tej zakładce. Kliknij ikonę odświeżenia, aby przeliczyć skrzynkę.
                    </div>
                  ) : (
                    items.map((it) => {
                      const active = passport?.id === it.id;
                      return (
                        <div
                          key={it.id}
                          className={`v2Row ${active ? "v2RowActive" : ""}`}
                          onClick={() => void selectCase(it.id, true)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void selectCase(it.id, true);
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                            {kind === "defect" && writable && it.status === "new" && (
                              <input
                                type="checkbox"
                                checked={picked.includes(it.id)}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() =>
                                  setPicked((p) =>
                                    p.includes(it.id)
                                      ? p.filter((x) => x !== it.id)
                                      : [...p, it.id],
                                  )
                                }
                              />
                            )}
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  fontWeight: 650,
                                  fontSize: "0.86rem",
                                  textDecoration: it.status === "rejected" ? "line-through" : "none",
                                  color: it.status === "rejected" ? "#6b7f94" : "var(--pzn-navy)",
                                }}
                              >
                                {it.address || it.title}
                              </div>
                              <div style={{ fontSize: "0.75rem", color: "#5f7488" }}>
                                {it.problem_label} · {it.district}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                            <span className="mono" style={{ fontSize: "0.78rem", fontWeight: 600 }}>
                              {it.report_count}
                            </span>
                            {(it.sor_cases ?? 0) > 0 && (
                              <span className="v2Tag v2TagRed">{it.sor_cases} SOR</span>
                            )}
                            <span
                              className={`v2Tag ${
                                it.status === "rejected"
                                  ? "v2TagRed"
                                  : it.status === "approved"
                                    ? "v2TagSolid"
                                    : ""
                              }`}
                            >
                              {statusLabel[it.status] ?? it.status}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Focused Decision Sheet */}
                {passport && (
                  <div style={{ padding: "18px", borderTop: "2px solid var(--pzn-blue)" }}>
                    <div style={{ fontSize: "0.74rem", fontWeight: 600, color: "var(--pzn-blue)" }}>
                      Adresat: {passport.recipient}
                    </div>
                    <h2 style={{ fontSize: "1.1rem", fontWeight: 700, marginTop: 3 }}>
                      {passport.title}
                    </h2>
                    <div style={{ display: "flex", gap: 12, marginTop: 6, fontSize: "0.78rem", color: "#4f6478", flexWrap: "wrap" }}>
                      <span className="mono">
                        <strong>{passport.report_count}</strong> zgłoszeń
                      </span>
                      <span className="mono" style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--pzn-blue)" }}>
                        <ThumbsUp size={12} /> {passport.support_sum ?? 0} poparcia
                      </span>
                      {(passport.sor_cases ?? 0) > 0 && (
                        <span className="mono" style={{ color: "var(--pzn-red)", fontWeight: 700 }}>
                          {passport.sor_cases} SOR
                        </span>
                      )}
                    </div>

                    <div className="v2StepBar">
                      <div className="v2StepDot v2StepDotDone">1. Zgłoszenia</div>
                      <div className="v2StepDot v2StepDotDone">2. Weryfikacja OSM</div>
                      <div className={`v2StepDot ${passport.status !== "new" ? "v2StepDotDone" : ""}`}>
                        3.{" "}
                        {passport.status === "approved"
                          ? "Zatwierdzono"
                          : passport.status === "rejected"
                            ? "Odrzucono"
                            : "Decyzja"}
                      </div>
                      <div className={`v2StepDot ${passport.status === "approved" ? "v2StepDotDone" : ""}`}>
                        4. Pismo A4
                      </div>
                    </div>

                    {passport.years.length > 1 && (
                      <div style={{ marginTop: 14, width: "100%", height: 115 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={passport.years} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="2 2" stroke="#d7e1ea" vertical={false} />
                            <XAxis dataKey="year" tick={{ fontSize: 10, fill: "#4f6478", fontFamily: "var(--font-mono)" }} axisLine={{ stroke: "#d7e1ea" }} tickLine={false} />
                            <YAxis tick={{ fontSize: 10, fill: "#4f6478", fontFamily: "var(--font-mono)" }} axisLine={false} tickLine={false} />
                            <Tooltip
                              contentStyle={{ background: "#0f253c", border: 0, color: "#fff", fontSize: 11 }}
                              formatter={(v) => [`${v} zgł.`, "Rok"]}
                            />
                            <Area type="monotone" dataKey="count" stroke="#005ca9" strokeWidth={2.2} fill="#005ca9" fillOpacity={0.12} />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    )}

                    <div style={{ marginTop: 14, borderTop: "1px solid var(--pzn-border)" }}>
                      {(["immediate", "organizational", "infrastructure"] as const).map((hk) =>
                        passport.horizons[hk].map((h, i) => {
                          const isRej = h.status === "rejected";
                          return (
                            <div
                              key={`${hk}-${i}`}
                              style={{
                                padding: "9px 0",
                                borderBottom: "1px solid var(--pzn-border)",
                                display: "grid",
                                gridTemplateColumns: "92px minmax(0, 1fr)",
                                gap: 10,
                                alignItems: "start",
                                fontSize: "0.79rem",
                              }}
                            >
                              <span className={`v2Tag ${isRej ? "v2TagRed" : ""}`} style={{ textAlign: "center" }}>
                                {isRej
                                  ? "ODRZUCONE"
                                  : hk === "immediate"
                                    ? "DORAŹNE"
                                    : hk === "organizational"
                                      ? "ORGANIZ."
                                      : "INFRASTR."}
                              </span>
                              <div>
                                <div
                                  style={{
                                    fontWeight: 650,
                                    textDecoration: isRej ? "line-through" : "none",
                                    color: isRej ? "#5f7488" : "var(--pzn-navy)",
                                  }}
                                >
                                  {h.title}
                                </div>
                                <div style={{ color: "#4f6478", fontSize: "0.74rem", marginTop: 2 }}>
                                  {h.reason}
                                </div>
                              </div>
                            </div>
                          );
                        }),
                      )}
                    </div>

                    <div
                      style={{
                        marginTop: 16,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ display: "flex", gap: 6 }}>
                        {writable && passport.status === "new" && (
                          <>
                            <button
                              type="button"
                              className="v2Btn v2BtnSolid"
                              onClick={() => {
                                setReason("Potwierdzam zasadność i właściwość adresata.");
                                setDecisionModal("approved");
                              }}
                            >
                              <Check size={13} /> Zatwierdź
                            </button>
                            <button
                              type="button"
                              className="v2Btn v2BtnDanger"
                              onClick={() => {
                                setReason("");
                                setDecisionModal("rejected");
                              }}
                            >
                              <XCircle size={13} /> Odrzuć
                            </button>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        className="v2Btn"
                        onClick={() => {
                          setTab("letter");
                          if (!doc) void loadDocument(passport.id, passport.document);
                        }}
                      >
                        <FileText size={13} /> Pismo A4 →
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: INWESTYCJE (LABORATORIUM ZMIAN — PONIOLI EFFECTS ENGINE) */}
            {tab === "effects" && (
              <EffectsLab
                api={api}
                onFocusMap={(t) => setFocusTarget(t)}
              />
            )}

            {/* TAB 3: STATYSTYKI */}
            {tab === "stats" && (
              <div style={{ padding: 18, display: "grid", gap: 18 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <strong style={{ fontSize: "0.92rem" }}>Struktura zdarzeń SOR</strong>
                  <div style={{ display: "flex", gap: 4 }}>
                    {[
                      ["vehicle", "Pojazd"],
                      ["injury", "Urazy"],
                      ["mechanism", "Mechanizm"],
                      ["age_band", "Wiek"],
                    ].map(([k, n]) => (
                      <button
                        key={k}
                        type="button"
                        className={`v2Btn ${group === k ? "v2BtnSolid" : ""}`}
                        style={{ height: 26, padding: "0 8px", fontSize: "0.73rem" }}
                        onClick={() => setGroup(k)}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ width: "100%", height: 240 }}>
                  {breakdown.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={breakdown.map((b) => ({
                          name: label(b.key) + (b.assertion ? ` (${label(b.assertion)})` : ""),
                          count: b.count,
                        }))}
                        layout="vertical"
                        margin={{ top: 0, right: 16, left: 0, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="2 2" stroke="#d7e1ea" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 10, fill: "#4f6478", fontFamily: "var(--font-mono)" }} axisLine={{ stroke: "#d7e1ea" }} tickLine={false} />
                        <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 11, fill: "#0f253c" }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ background: "#0f253c", border: 0, color: "#fff", fontSize: 11 }} />
                        <Bar dataKey="count" fill="#005ca9" barSize={16} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <p style={{ color: "#5f7488", fontSize: "0.84rem" }}>
                      Brak przypadków SOR w aktywnym zbiorze.
                    </p>
                  )}
                </div>

                <div style={{ borderTop: "1px solid var(--pzn-border)", paddingTop: 14 }}>
                  <div className="mono" style={{ fontSize: "0.7rem", color: "#5f7488", marginBottom: 8 }}>
                    NAJPILNIEJSZE SKUPISKA (KLIK PRZELATUJE MAPĄ)
                  </div>
                  {topClusters.slice(0, 6).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="v2Row"
                      style={{ padding: "10px 4px" }}
                      onClick={() => {
                        if (c.latitude && c.longitude) {
                          setFocusTarget({
                            lat: c.latitude,
                            lon: c.longitude,
                            label: c.address ?? "Skupisko",
                            problem: c.problem_code,
                          });
                        }
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: "0.84rem" }}>{c.address ?? "Poznań"}</strong>
                        <div style={{ fontSize: "0.73rem", color: "#5f7488" }}>{c.district}</div>
                      </div>
                      <span className="mono" style={{ fontSize: "0.76rem", color: "#374b60" }}>
                        {c.report_count} zgł.
                        {sorCount(c.sor_cases) > 0 ? ` · ${sorCount(c.sor_cases)} SOR` : ""}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 3: PISMO A4 (ALWAYS SHOWS PDF/DOCX + FETCHES /inbox/{id}/document!) */}
            {tab === "letter" && (
              <div style={{ padding: 18 }}>
                {!passport ? (
                  <p style={{ color: "#5f7488", fontSize: "0.85rem" }}>
                    Wybierz sprawę w zakładce Skrzynka, aby wyświetlić i pobrać pismo.
                  </p>
                ) : (
                  <>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        paddingBottom: 12,
                        borderBottom: "1px solid var(--pzn-border)",
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        className={`v2Tag ${
                          passport.status === "rejected"
                            ? "v2TagRed"
                            : passport.status === "approved"
                              ? "v2TagSolid"
                              : ""
                        }`}
                      >
                        {statusLabel[passport.status] ?? passport.status}
                      </span>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="v2Btn v2BtnSolid"
                          disabled={busy}
                          onClick={() => void downloadDoc("pdf")}
                        >
                          <Download size={13} /> Pobierz PDF
                        </button>
                        <button
                          type="button"
                          className="v2Btn"
                          disabled={busy}
                          onClick={() => void downloadDoc("docx")}
                        >
                          <Download size={13} /> Pobierz DOCX
                        </button>
                        <button type="button" className="v2Btn" onClick={() => window.print()}>
                          <Printer size={13} />
                        </button>
                      </div>
                    </div>

                    {loadingDoc && !doc ? (
                      <p style={{ padding: "24px 0", color: "#5f7488", fontSize: "0.84rem" }}>
                        Wczytywanie treści pisma…
                      </p>
                    ) : doc ? (
                      <article style={{ padding: "20px 4px", fontSize: "0.85rem", lineHeight: 1.6 }}>
                        <div className="mono" style={{ fontSize: "0.74rem", color: "#5f7488" }}>
                          {doc.number} · Poznań, {doc.date}
                        </div>
                        <div style={{ marginTop: 10 }}>
                          <strong>Adresat:</strong> {doc.recipient}
                        </div>
                        <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: "12px 0" }}>
                          {doc.subject}
                        </h2>
                        {doc.body
                          .filter((b) => b !== notReq)
                          .map((b, i) => (
                            <p key={i} style={{ marginBottom: 10 }}>
                              {b}
                            </p>
                          ))}
                        {notReq && (
                          <div
                            style={{
                              borderLeft: "3px solid var(--pzn-red)",
                              background: "#fdecec",
                              padding: "10px 12px",
                              margin: "12px 0",
                              fontSize: "0.81rem",
                              color: "#7f1d1d",
                            }}
                          >
                            {notReq}
                          </div>
                        )}
                        <table className="dataTable" style={{ marginTop: 12, fontSize: "0.8rem" }}>
                          <tbody>
                            {doc.evidence.map((e, i) => (
                              <tr key={i}>
                                <td style={{ color: "#4f6478" }}>{e.label}</td>
                                <td className="mono" style={{ fontWeight: 600 }}>{e.value}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </article>
                    ) : (
                      <p style={{ padding: "24px 0", color: "#5f7488", fontSize: "0.84rem" }}>
                        Nie udało się wczytać podglądu treści — możesz nadal pobrać plik PDF lub DOCX przyciskami powyżej.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            {/* TAB 4: STREFA SOR (REAL DATASET SWITCHER + AI + NOTES + PHOTO MODERATION) */}
            {tab === "sor" && (
              <div style={{ padding: 18, display: "grid", gap: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Database size={14} color="var(--pzn-blue)" />
                    <select
                      aria-label="Zbiór danych"
                      value={ds}
                      style={{ height: 30, fontSize: "0.78rem", maxWidth: 220 }}
                      onChange={(e) => setDs(e.target.value)}
                    >
                      {!sets.length && <option value="">Brak zbiorów</option>}
                      {sets.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div style={{ display: "flex", gap: 4 }}>
                    {[
                      ["ai", "Jakość AI"],
                      ["notes", `Notatki (${reviews.length})`],
                      ["moderation", "Zdjęcia"],
                    ].map(([k, n]) => (
                      <button
                        key={k}
                        type="button"
                        className={`v2Btn ${sorSub === k ? "v2BtnSolid" : ""}`}
                        style={{ height: 28, padding: "0 9px", fontSize: "0.74rem" }}
                        onClick={() => setSorSub(k as "ai" | "notes" | "moderation")}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                {sorSub === "ai" && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", border: "1px solid var(--pzn-border)", borderRadius: 4 }}>
                    <div style={{ padding: 12, borderRight: "1px solid var(--pzn-border)" }}>
                      <div className="mono" style={{ fontSize: "0.66rem", color: "#5f7488" }}>BEZ PEŁNEGO LLM</div>
                      <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700, color: "var(--pzn-blue)" }}>
                        {eff?.pcss_avoided_pct != null ? `${eff.pcss_avoided_pct.toFixed(0)}%` : "—"}
                      </div>
                    </div>
                    <div style={{ padding: 12, borderRight: "1px solid var(--pzn-border)" }}>
                      <div className="mono" style={{ fontSize: "0.66rem", color: "#5f7488" }}>TOKENY / PRZYP.</div>
                      <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700 }}>
                        {fmt(eff?.tokens?.avg_per_case)}
                      </div>
                    </div>
                    <div style={{ padding: 12 }}>
                      <div className="mono" style={{ fontSize: "0.66rem", color: "#5f7488" }}>ŚR. CZAS</div>
                      <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700 }}>
                        {eff?.latency_ms?.avg != null
                          ? `${(eff.latency_ms.avg / 1000).toFixed(1)} s`
                          : "—"}
                      </div>
                    </div>
                  </div>
                )}

                {sorSub === "notes" && (
                  <div style={{ display: "grid", gap: 10 }}>
                    {reviews.length === 0 ? (
                      <p style={{ color: "#5f7488", fontSize: "0.84rem" }}>
                        Brak notatek oczekujących na weryfikację w tym zbiorze.
                      </p>
                    ) : (
                      reviews.map((r) => {
                        const res = r.result as Record<string, unknown>;
                        const quotes = Array.isArray(res.evidence_quotes)
                          ? (res.evidence_quotes as string[])
                          : [];
                        return (
                          <div
                            key={r.id}
                            style={{
                              border: "1px solid var(--pzn-border)",
                              borderRadius: 4,
                              padding: 12,
                              fontSize: "0.81rem",
                            }}
                          >
                            <div className="mono" style={{ fontSize: "0.7rem", color: "#5f7488", marginBottom: 6 }}>
                              {r.notes[0]?.source_ref} · {r.ruleset_version ?? r.route}
                            </div>
                            <p style={{ lineHeight: 1.55 }}>
                              {highlightQuotes(r.notes[0]?.text ?? "", quotes)}
                            </p>
                            {analyst && (
                              <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                                <button
                                  type="button"
                                  className="v2Btn v2BtnSolid"
                                  onClick={() =>
                                    void runTask(async () => {
                                      await api(`/review/${r.id}`, "PATCH", {
                                        decision: "approve",
                                        reason: "Zgodne z notatką SOR",
                                        expected_version: r.version,
                                      });
                                      toast.success("Zatwierdzono notatkę SOR");
                                      setSerial((s) => s + 1);
                                    })
                                  }
                                >
                                  <Check size={13} /> Akceptuj
                                </button>
                                <button
                                  type="button"
                                  className="v2Btn v2BtnDanger"
                                  onClick={() =>
                                    void runTask(async () => {
                                      await api(`/review/${r.id}`, "PATCH", {
                                        decision: "reject",
                                        reason: "Niezgodne z notatką",
                                        expected_version: r.version,
                                      });
                                      toast.info("Odrzucono wynik ekstrakcji");
                                      setSerial((s) => s + 1);
                                    })
                                  }
                                >
                                  <XCircle size={13} /> Odrzuć
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {sorSub === "moderation" &&
                  (ds ? (
                    <Moderation api={api} token={token} ds={ds} run={runTask} />
                  ) : (
                    <p style={{ color: "#5f7488", fontSize: "0.84rem" }}>Wybierz zbiór SOR.</p>
                  ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Decision Modal */}
      <Modal
        open={decisionModal !== null}
        title={decisionModal === "approved" ? "Zatwierdzenie sprawy" : "Odrzucenie sprawy"}
        onClose={() => setDecisionModal(null)}
        footer={
          <>
            <button type="button" className="v2Btn" onClick={() => setDecisionModal(null)}>
              Anuluj
            </button>
            <button
              type="button"
              className={`v2Btn ${decisionModal === "approved" ? "v2BtnSolid" : "v2BtnDanger"}`}
              disabled={busy || reason.trim().length < 3}
              onClick={() => decisionModal && void decide(decisionModal, reason.trim())}
            >
              Potwierdź
            </button>
          </>
        }
      >
        <label style={{ display: "grid", gap: 6, fontSize: "0.84rem", fontWeight: 600 }}>
          Uzasadnienie decyzji
          <textarea
            rows={3}
            value={reason}
            placeholder="Wpisz powód (min. 3 znaki)…"
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      </Modal>

      {/* Thresholds Modal */}
      <Modal
        open={thOpen}
        title="Progi tworzenia spraw"
        onClose={() => setThOpen(false)}
        footer={
          <>
            <button type="button" className="v2Btn" onClick={() => setThOpen(false)}>
              Anuluj
            </button>
            {writable && (
              <button
                type="button"
                className="v2Btn v2BtnSolid"
                disabled={busy}
                onClick={() => void saveThresholds()}
              >
                Zapisz i przelicz
              </button>
            )}
          </>
        }
      >
        <div style={{ display: "grid", gap: 12 }}>
          <label style={{ display: "grid", gap: 5, fontSize: "0.84rem", fontWeight: 600 }}>
            Usterka: min. zgłoszeń
            <input type="number" min={0} value={th.dm} disabled={!writable} onChange={(e) => setTh({ ...th, dm: e.target.value })} />
          </label>
          <label style={{ display: "grid", gap: 5, fontSize: "0.84rem", fontWeight: 600 }}>
            Wniosek: min. zgłoszeń
            <input type="number" min={0} value={th.rm} disabled={!writable} onChange={(e) => setTh({ ...th, rm: e.target.value })} />
          </label>
          <label style={{ display: "grid", gap: 5, fontSize: "0.84rem", fontWeight: 600 }}>
            Wniosek: min. przypadków SOR
            <input type="number" min={0} value={th.rs} disabled={!writable} onChange={(e) => setTh({ ...th, rs: e.target.value })} />
          </label>
        </div>
      </Modal>
    </div>
  );
}
