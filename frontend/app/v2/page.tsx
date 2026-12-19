"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  Contrast,
  Download,
  FileText,
  Printer,
  RotateCcw,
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
import { client, label, request, type List, type Review, type Summary } from "../../components/api";
import type { InboxItem, InboxPassport } from "../../components/Inbox";
import type { Effectiveness } from "../../components/ExtractionStats";
import { Modal } from "../../components/ui/Modal";
import { useToast } from "../../components/ui/ToastProvider";

const V2SpatialMap = dynamic(() => import("../../components/V2SpatialMap"), {
  ssr: false,
  loading: () => (
    <div style={{ flex: 1, display: "grid", placeItems: "center", color: "#71717a" }}>
      Wczytywanie mapy OpenStreetMap…
    </div>
  ),
});

type Tab = "inbox" | "stats" | "letter" | "sor";
type Breakdown = { key: string; count: number; assertion?: string };

const fmt = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pl-PL");

const statusLabel: Record<string, string> = {
  new: "Nowa",
  approved: "Zatwierdzona",
  rejected: "Odrzucona",
};

export default function V2Page() {
  const toast = useToast();
  const [token, setToken] = useState("demo-officer");
  const api = useMemo(() => client(token), [token]);
  const writable = token === "demo-officer" || token === "demo-manager";

  const [tab, setTab] = useState<Tab>("inbox");
  const [kind, setKind] = useState<"request" | "defect">("request");
  const [items, setItems] = useState<InboxItem[]>([]);
  const [counts, setCounts] = useState({ request: 0, defect: 0 });
  const [passport, setPassport] = useState<InboxPassport | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [serial, setSerial] = useState(0);
  const [busy, setBusy] = useState(false);

  const [citySummary, setCitySummary] = useState<{ total: number; clusters: number } | null>(null);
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
  const [highContrast, setHighContrast] = useState(false);

  const selectCase = useCallback(
    async (id: string, fly = true) => {
      try {
        const p = await api<InboxPassport>("/inbox/" + id);
        setPassport(p);
        if (fly && p.latitude && p.longitude) {
          setFocusTarget({
            lat: p.latitude,
            lon: p.longitude,
            label: p.address ?? p.title,
            problem: p.problem_code ?? "tram_tracks",
          });
        }
      } catch (e) {
        toast.error("Błąd wczytywania sprawy", e instanceof Error ? e.message : "");
      }
    },
    [api, toast],
  );

  useEffect(() => {
    let active = true;
    Promise.all([
      api<{ total: number; clusters: number }>("/city/reports/summary").catch(() => null),
      api<Summary>("/analytics/summary?dataset_id=ds-pitch").catch(() => null),
      api<{ total: number }>("/inbox?kind=request").catch(() => ({ total: 0 })),
      api<{ total: number }>("/inbox?kind=defect").catch(() => ({ total: 0 })),
      api<Effectiveness>("/review/effectiveness?dataset_id=ds-pitch").catch(() => null),
      api<List<Review>>("/review?dataset_id=ds-pitch").catch(() => ({ items: [] })),
    ]).then(([cs, ss, rc, dc, ef, rv]) => {
      if (!active) return;
      if (cs) setCitySummary(cs);
      if (ss) setSorSummary(ss);
      setCounts({ request: rc.total, defect: dc.total });
      if (ef) setEff(ef);
      setReviews(rv.items);
    });
    return () => {
      active = false;
    };
  }, [api, serial]);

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
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, kind, serial, selectCase]);

  useEffect(() => {
    let active = true;
    api<List<Breakdown>>(`/analytics/breakdown?dataset_id=ds-pitch&group_by=${group}`)
      .then((r) => active && setBreakdown(r.items))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, group]);

  async function decide(status: "approved" | "rejected" | "new", text: string) {
    if (!passport) return;
    setBusy(true);
    try {
      const updated = await api<InboxPassport>(`/inbox/${passport.id}/decision`, "POST", {
        status,
        reason: text,
      });
      setPassport(updated);
      setItems((prev) =>
        prev.map((x) => (x.id === updated.id ? { ...x, status: updated.status } : x)),
      );
      setDecisionModal(null);
      setReason("");
      toast.success(
        status === "approved"
          ? "Sprawa zatwierdzona"
          : status === "rejected"
            ? "Sprawa odrzucona"
            : "Przywrócono do oceny",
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

  async function downloadDoc(ext: "pdf" | "docx") {
    if (!passport) return;
    try {
      const res = await request(token, `/inbox/${passport.id}/document.${ext}`);
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = href;
      a.download = `${(passport.document?.number ?? passport.id).replace(/[\\/:*?"<>|\s]+/g, "-")}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 5000);
      toast.success(`Pobrano ${ext.toUpperCase()}`, a.download);
    } catch (e) {
      toast.error("Błąd pobierania", e instanceof Error ? e.message : "");
    }
  }

  const doc = passport?.document ?? null;
  const notReq = doc?.body.find((p) => p.toLowerCase().includes("nie wnioskujemy"));

  return (
    <div className={`v2Shell ${highContrast ? "v2Contrast" : ""}`}>
      {/* OFFICIAL POZNAŃ SMART CITY TOP BAR (#005CA9) + WCAG CONTRAST */}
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
              <strong className="mono">{fmt(citySummary?.total ?? 124819)}</strong>
            </div>
            <div className="v2StatCell">
              <span>Skupiska</span>
              <strong className="mono">{fmt(citySummary?.clusters ?? 554)}</strong>
            </div>
            <div className="v2StatCell">
              <span>SOR</span>
              <strong className="mono">{fmt(sorSummary?.case_count ?? 69)}</strong>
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
            aria-label="Rola"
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
              setToken(e.target.value);
              toast.info("Zmieniono rolę", e.target.value === "demo-officer" ? "Urzędnik" : "Analityk");
            }}
          >
            <option value="demo-officer" style={{ color: "#0f253c" }}>Urzędnik</option>
            <option value="demo-analyst" style={{ color: "#0f253c" }}>Analityk</option>
            <option value="demo-manager" style={{ color: "#0f253c" }}>Kierownik</option>
          </select>
          <Link href="/v2/mieszkancy" className="v2BtnTop" style={{ textDecoration: "none" }}>
            Portal <ArrowUpRight size={13} />
          </Link>
          <Link href="/" className="v2BtnTop" style={{ textDecoration: "none" }}>
            Wersja /
          </Link>
        </div>
      </header>

      {/* PERSISTENT 58/42 SPATIAL COMMAND SPLIT */}
      <div className="v2Body">
        <V2SpatialMap
          api={api}
          focusTarget={focusTarget}
          onPointInspect={(lbl) => {
            const hit = items.find(
              (x) => x.address && lbl.toLowerCase().includes(x.address.toLowerCase().split(" ")[0]),
            );
            if (hit) void selectCase(hit.id, false);
          }}
        />

        <aside className="v2Panel">
          <nav className="v2Tabs" aria-label="Panel roboczy">
            {[
              ["inbox", `Skrzynka (${counts.request + counts.defect})`],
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
            {/* TAB 1: SKRZYNKA (LIVE SYNCED WITH MAP) */}
            {tab === "inbox" && (
              <div>
                <div
                  style={{
                    padding: "10px 18px",
                    borderBottom: "1px solid #e4e4e7",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    background: "#fafafa",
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
                </div>

                {/* Hairline Issue List */}
                <div>
                  {items.map((it) => {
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
                                  p.includes(it.id) ? p.filter((x) => x !== it.id) : [...p, it.id],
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
                                color: it.status === "rejected" ? "#71717a" : "#09090b",
                              }}
                            >
                              {it.address}
                            </div>
                            <div style={{ fontSize: "0.75rem", color: "#71717a" }}>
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
                            {statusLabel[it.status]}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Inline Focused Decision Sheet — Smart City Poznań Style */}
                {passport && (
                  <div style={{ padding: "18px", borderTop: "2px solid var(--pzn-blue)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                      <div>
                        <div style={{ fontSize: "0.74rem", fontWeight: 600, color: "var(--pzn-blue)" }}>
                          Adresat: {passport.recipient}
                        </div>
                        <h2 style={{ fontSize: "1.1rem", fontWeight: 700, marginTop: 3 }}>
                          {passport.title}
                        </h2>
                        <div style={{ display: "flex", gap: 12, marginTop: 6, fontSize: "0.78rem", color: "#4f6478" }}>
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
                      </div>
                      {passport.status !== "new" && writable && (
                        <button
                          type="button"
                          className="v2Btn"
                          onClick={() => void decide("new", "Przywrócono do ponownej oceny.")}
                        >
                          <RotateCcw size={12} /> Przywróć
                        </button>
                      )}
                    </div>

                    {/* Smart City Poznań status progress bar */}
                    <div className="v2StepBar">
                      <div className="v2StepDot v2StepDotDone">1. Zgłoszenia</div>
                      <div className="v2StepDot v2StepDotDone">2. Weryfikacja OSM</div>
                      <div className={`v2StepDot ${passport.status !== "new" ? "v2StepDotDone" : ""}`}>
                        3. {passport.status === "approved" ? "Zatwierdzono" : passport.status === "rejected" ? "Odrzucono" : "Decyzja"}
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

                    {/* Swiss Structured Horizons Table */}
                    <div style={{ marginTop: 14, borderTop: "1px solid #e4e4e7" }}>
                      {(["immediate", "organizational", "infrastructure"] as const).map((hk) =>
                        passport.horizons[hk].map((h, i) => {
                          const isRej = h.status === "rejected";
                          return (
                            <div
                              key={`${hk}-${i}`}
                              style={{
                                padding: "9px 0",
                                borderBottom: "1px solid #ececee",
                                display: "grid",
                                gridTemplateColumns: "92px minmax(0, 1fr)",
                                gap: 10,
                                alignItems: "start",
                                fontSize: "0.79rem",
                              }}
                            >
                              <span className={`v2Tag ${isRej ? "v2TagRed" : ""}`} style={{ textAlign: "center" }}>
                                {isRej ? "ODRZUCONE" : hk === "immediate" ? "DORAŹNE" : hk === "organizational" ? "ORGANIZ." : "INFRASTR."}
                              </span>
                              <div>
                                <div
                                  style={{
                                    fontWeight: 650,
                                    textDecoration: isRej ? "line-through" : "none",
                                    color: isRej ? "#71717a" : "#09090b",
                                  }}
                                >
                                  {h.title}
                                </div>
                                <div style={{ color: "#52525b", fontSize: "0.74rem", marginTop: 2 }}>
                                  {h.reason}
                                </div>
                              </div>
                            </div>
                          );
                        }),
                      )}
                    </div>

                    {/* Sticky decision buttons */}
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
                        onClick={() => setTab("letter")}
                      >
                        <FileText size={13} /> Pismo A4 →
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: STATYSTYKI (STARK MONOCHROME) */}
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
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={breakdown.map((b) => ({
                        name: label(b.key) + (b.assertion ? ` (${label(b.assertion)})` : ""),
                        count: b.count,
                      }))}
                      layout="vertical"
                      margin={{ top: 0, right: 16, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="2 2" stroke="#e4e4e7" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 10, fill: "#71717a", fontFamily: "var(--font-mono)" }} axisLine={{ stroke: "#e4e4e7" }} tickLine={false} />
                      <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 11, fill: "#09090b" }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ background: "#09090b", border: 0, color: "#fff", fontSize: 11 }} />
                      <Bar dataKey="count" fill="#005ca9" barSize={16} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div style={{ borderTop: "1px solid #e4e4e7", paddingTop: 14 }}>
                  <div className="mono" style={{ fontSize: "0.7rem", color: "#71717a", marginBottom: 8 }}>
                    KLIKNIJ PUNKT, ABY PRZELECIEĆ MAPĄ
                  </div>
                  {[
                    { name: "Święty Marcin 33", sub: "212 zgł. · 7 SOR", lat: 52.4077, lon: 16.9234, p: "vehicle_on_sidewalk" },
                    { name: "Most Teatralny", sub: "94 zgł. · 5 SOR", lat: 52.4098, lon: 16.9129, p: "tram_tracks" },
                    { name: "Szamarzewskiego 42", sub: "50 zgł. · 4 SOR", lat: 52.41138, lon: 16.89609, p: "surface_defect" },
                    { name: "Rondo Kaponiera", sub: "64 zgł. · 3 SOR", lat: 52.4075, lon: 16.91214, p: "signal_fault" },
                  ].map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      className="v2Row"
                      style={{ padding: "10px 4px" }}
                      onClick={() => setFocusTarget({ lat: s.lat, lon: s.lon, label: s.name, problem: s.p })}
                    >
                      <strong style={{ fontSize: "0.84rem" }}>{s.name}</strong>
                      <span className="mono" style={{ fontSize: "0.76rem", color: "#52525b" }}>{s.sub}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 3: PISMO A4 */}
            {tab === "letter" && passport && doc && (
              <div style={{ padding: 18 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    paddingBottom: 12,
                    borderBottom: "1px solid #e4e4e7",
                    flexWrap: "wrap",
                  }}
                >
                  <span className={`v2Tag ${passport.status === "rejected" ? "v2TagRed" : passport.status === "approved" ? "v2TagSolid" : ""}`}>
                    {statusLabel[passport.status]}
                  </span>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button type="button" className="v2Btn v2BtnSolid" onClick={() => void downloadDoc("pdf")}>
                      <Download size={13} /> PDF
                    </button>
                    <button type="button" className="v2Btn" onClick={() => void downloadDoc("docx")}>
                      <Download size={13} /> DOCX
                    </button>
                    <button type="button" className="v2Btn" onClick={() => window.print()}>
                      <Printer size={13} />
                    </button>
                  </div>
                </div>

                <article style={{ padding: "20px 4px", fontSize: "0.85rem", lineHeight: 1.6 }}>
                  <div className="mono" style={{ fontSize: "0.74rem", color: "#71717a" }}>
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
                        borderLeft: "3px solid #d92d20",
                        background: "#fef2f2",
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
                          <td style={{ color: "#52525b" }}>{e.label}</td>
                          <td className="mono" style={{ fontWeight: 600 }}>{e.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </article>
              </div>
            )}

            {/* TAB 4: STREFA SOR / JAKOŚĆ AI */}
            {tab === "sor" && (
              <div style={{ padding: 18, display: "grid", gap: 16 }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", border: "1px solid #e4e4e7" }}>
                  <div style={{ padding: 12, borderRight: "1px solid #e4e4e7" }}>
                    <div className="mono" style={{ fontSize: "0.66rem", color: "#71717a" }}>TOKENY</div>
                    <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700 }}>-78%</div>
                  </div>
                  <div style={{ padding: 12, borderRight: "1px solid #e4e4e7" }}>
                    <div className="mono" style={{ fontSize: "0.66rem", color: "#71717a" }}>BEZ PEŁNEGO LLM</div>
                    <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700 }}>
                      {eff?.pcss_avoided_pct ?? 100}%
                    </div>
                  </div>
                  <div style={{ padding: 12 }}>
                    <div className="mono" style={{ fontSize: "0.66rem", color: "#71717a" }}>CZAS BIELIKA</div>
                    <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700 }}>2.8 s</div>
                  </div>
                </div>

                <div>
                  <div className="mono" style={{ fontSize: "0.7rem", color: "#71717a", marginBottom: 8 }}>
                    WERYFIKACJA NOTATEK SOR (RESTRICTED · RODO)
                  </div>
                  {reviews.map((r) => (
                    <div
                      key={r.id}
                      style={{
                        border: "1px solid #e4e4e7",
                        padding: 12,
                        marginBottom: 10,
                        fontSize: "0.81rem",
                      }}
                    >
                      <div className="mono" style={{ fontSize: "0.7rem", color: "#71717a", marginBottom: 6 }}>
                        {r.notes[0]?.source_ref} · {r.ruleset_version}
                      </div>
                      <p style={{ lineHeight: 1.55 }}>{r.notes[0]?.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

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
    </div>
  );
}
