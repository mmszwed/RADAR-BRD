"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Ban,
  Bike,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  TrendingUp,
  XCircle,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Api } from "./api";
import { Modal } from "./ui/Modal";
import { useToast } from "./ui/ToastProvider";

export type InboxKind = "defect" | "request";
export type InboxStatus = "new" | "approved" | "rejected";

export type InboxItem = {
  id: string;
  kind: InboxKind;
  status: InboxStatus;
  problem_code: string | null;
  problem_label: string | null;
  title: string;
  address: string | null;
  district: string | null;
  report_count: number;
  support_sum: number | null;
  sor_cases: number | null;
  recipient: string | null;
  recipient_reason: string | null;
  threshold_reason: string | null;
  first_at: string | null;
  last_at: string | null;
};

export type Horizon = {
  title: string;
  unit: string;
  status: "justified" | "rejected" | "no_check" | "proposed";
  reason: string;
};

export type InboxDoc = {
  number: string;
  date: string;
  recipient: string;
  subject: string;
  body: string[];
  evidence: { label: string; value: string }[];
  horizons: { horizon: string; items: string[] }[];
  sources: string[];
  limitations: string[];
};

export type InboxPassport = InboxItem & {
  latitude: number | null;
  longitude: number | null;
  radius_m: number | null;
  statuses: { label: string; count: number }[];
  years: { year: number; count: number }[];
  handlers: { name: string; count: number }[];
  sor: {
    dataset: string | null;
    cases: number;
    examples: {
      label: string | null;
      vehicle: string | null;
      mechanism: string | null;
      contact_date: string | null;
    }[];
  } | null;
  counters: {
    name: string;
    daily_avg: number | null;
    distance_m: number | null;
  }[];
  horizons: {
    immediate: Horizon[];
    organizational: Horizon[];
    infrastructure: Horizon[];
  };
  sources: { name: string; detail: string | null; url: string | null }[];
  history: {
    at: string;
    actor: string | null;
    action: string;
    reason: string | null;
  }[];
  document: InboxDoc | null;
};

type Settings = {
  thresholds: {
    defect: { min_reports: number };
    request: { min_reports: number; min_sor_cases: number };
  };
  updated_by: string | null;
  updated_at: string | null;
  note: string;
};

type Rebuild = {
  created: number;
  updated: number;
  below_threshold: number;
  defects: number;
  requests: number;
};

type Batch = { approved: string[]; skipped: { id: string; reason: string }[] };

const statusLabels: Record<InboxStatus, string> = {
  new: "Nowa",
  approved: "Zatwierdzona",
  rejected: "Odrzucona",
};

const horizonMeta = [
  { key: "immediate" as const, num: "01", name: "Doraźne", span: "Dni / tygodnie" },
  { key: "organizational" as const, num: "02", name: "Organizacyjne", span: "Miesiące" },
  { key: "infrastructure" as const, num: "03", name: "Infrastrukturalne", span: "Inwestycje" },
];

const fmtNum = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pl-PL");

const fmtDate = (s: string | null | undefined) => {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime())
    ? s
    : d.toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" });
};

export function InboxPanel({
  api,
  ds,
  role,
  onCountsChange,
  onOpenLetter,
  onSwitchToOfficer,
}: {
  api: Api;
  token: string;
  ds: string | null;
  role: string;
  onCountsChange?: (c: { defect: number; request: number }) => void;
  onOpenLetter: (passport: InboxPassport) => void;
  onSwitchToOfficer?: () => void;
}) {
  const toast = useToast();
  const writable = role === "officer" || role === "manager";

  const [kind, setKind] = useState<InboxKind>("request");
  const [status, setStatus] = useState("");
  const [items, setItems] = useState<InboxItem[]>([]);
  const [counts, setCounts] = useState({ defect: 0, request: 0 });
  const [serial, setSerial] = useState(0);
  const [busy, setBusy] = useState(false);

  const [settings, setSettings] = useState<Settings | null>(null);
  const [th, setTh] = useState({ dm: "10", rm: "25", rs: "1" });
  const [thOpen, setThOpen] = useState(false);

  const [picked, setPicked] = useState<string[]>([]);
  const [batchModalOpen, setBatchModalOpen] = useState(false);

  const [passport, setPassport] = useState<InboxPassport | null>(null);
  const [loadingPassport, setLoadingPassport] = useState(false);

  // Custom decision modal (replaces window.prompt!)
  const [decisionModal, setDecisionModal] = useState<"approved" | "rejected" | null>(null);
  const [decisionReason, setDecisionReason] = useState("");

  const reload = () => setSerial((s) => s + 1);
  const onCountsRef = useRef(onCountsChange);
  useEffect(() => {
    onCountsRef.current = onCountsChange;
  }, [onCountsChange]);

  const fetchPassport = useCallback(
    async (id: string) => {
      setLoadingPassport(true);
      try {
        const p = await api<InboxPassport>("/inbox/" + id);
        setPassport(p);
      } catch (e) {
        toast.error("Błąd wczytywania paszportu", e instanceof Error ? e.message : "");
      } finally {
        setLoadingPassport(false);
      }
    },
    [api, toast],
  );

  useEffect(() => {
    let active = true;
    api<{ items: InboxItem[]; total: number }>(
      "/inbox?kind=" + kind + (status ? "&status=" + status : ""),
    )
      .then((r) => {
        if (!active) return;
        setItems(r.items);
        if (r.items.length > 0) {
          setPassport((curr) => {
            if (curr && r.items.some((x) => x.id === curr.id)) return curr;
            void fetchPassport(r.items[0].id);
            return curr;
          });
        } else {
          setPassport(null);
        }
      })
      .catch((e: Error) => active && toast.error("Nie udało się pobrać skrzynki", e.message));
    return () => {
      active = false;
    };
  }, [api, kind, status, serial, fetchPassport, toast]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<{ total: number }>("/inbox?kind=defect"),
      api<{ total: number }>("/inbox?kind=request"),
    ])
      .then(([d, r]) => {
        if (!active) return;
        const c = { defect: d.total, request: r.total };
        setCounts(c);
        onCountsRef.current?.(c);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, serial]);

  useEffect(() => {
    let active = true;
    api<Settings>("/inbox/settings")
      .then((s) => {
        if (!active) return;
        setSettings(s);
        setTh({
          dm: String(s.thresholds.defect.min_reports),
          rm: String(s.thresholds.request.min_reports),
          rs: String(s.thresholds.request.min_sor_cases),
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api]);

  async function refreshInbox() {
    setBusy(true);
    try {
      const r = await api<Rebuild>(
        "/inbox/rebuild" + (ds ? "?dataset_id=" + encodeURIComponent(ds) : ""),
        "POST",
      );
      toast.success(
        "Skrzynka przeliczona",
        `Zaktualizowano ${r.updated} spraw (${r.defects} usterek, ${r.requests} wniosków). Poniżej progów: ${r.below_threshold}.`,
      );
      reload();
    } catch (e) {
      toast.error("Błąd odświeżania", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  async function saveThresholds() {
    const nums = [th.dm, th.rm, th.rs].map((v) =>
      v.trim() === "" ? NaN : Number(v),
    );
    if (nums.some((n) => !Number.isInteger(n) || n < 0)) {
      toast.warning("Niepoprawne progi", "Wpisz liczby całkowite nieujemne.");
      return;
    }
    setBusy(true);
    try {
      const s = await api<Settings>("/inbox/settings", "PUT", {
        defect: { min_reports: nums[0] },
        request: { min_reports: nums[1], min_sor_cases: nums[2] },
      });
      setSettings(s);
      await api<Rebuild>(
        "/inbox/rebuild" + (ds ? "?dataset_id=" + encodeURIComponent(ds) : ""),
        "POST",
      );
      setThOpen(false);
      toast.success(
        "Progi decyzyjne zapisane",
        `Usterka ≥ ${nums[0]} zgł., Wniosek ≥ ${nums[1]} zgł. lub ≥ ${nums[2]} SOR.`,
      );
      reload();
    } catch (e) {
      toast.error("Nie udało się zapisać progów", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  async function confirmBatchApprove() {
    setBusy(true);
    try {
      const r = await api<Batch>("/inbox/approve-batch", "POST", {
        ids: picked,
        confirmed: true,
      });
      setBatchModalOpen(false);
      setPicked([]);
      toast.success(
        `Zatwierdzono zbiorczo ${r.approved.length} usterek`,
        r.skipped.length
          ? `Pominięto ${r.skipped.length} pozycji.`
          : "Zlecenia przekazane do realizacji zarządcom dróg.",
      );
      reload();
      if (passport && r.approved.includes(passport.id)) {
        void fetchPassport(passport.id);
      }
    } catch (e) {
      toast.error("Błąd zatwierdzania zbiorczego", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  async function submitDecision() {
    if (!passport || !decisionModal) return;
    if (decisionReason.trim().length < 3) {
      toast.warning("Uzupełnij uzasadnienie", "Powód decyzji musi mieć co najmniej 3 znaki.");
      return;
    }
    setBusy(true);
    try {
      const updated = await api<InboxPassport>(
        "/inbox/" + passport.id + "/decision",
        "POST",
        { status: decisionModal, reason: decisionReason.trim() },
      );
      setPassport(updated);
      setDecisionModal(null);
      setDecisionReason("");
      toast.success(
        decisionModal === "approved" ? "Wniosek zatwierdzony" : "Sprawa odrzucona",
        `Zapisano decyzję w historii sprawy ${updated.address ?? updated.title}.`,
      );
      reload();
    } catch (e) {
      toast.error("Nie udało się zapisać decyzji", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  const selectable = items.filter((i) => i.kind === "defect" && i.status === "new");
  const pickable = writable && kind === "defect";
  const togglePick = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const toggleAll = () =>
    setPicked(
      picked.length === selectable.length ? [] : selectable.map((i) => i.id),
    );

  // Compute yearly growth multiplier for visual badge
  const growthLabel = (() => {
    const yrs = passport?.years ?? [];
    if (yrs.length < 2) return null;
    const first = yrs[0].count;
    const last = yrs[yrs.length - 1].count;
    if (first <= 0) return null;
    const ratio = (last / first).toFixed(1).replace(".0", "");
    return `×${ratio} (${yrs[0].year}→${yrs[yrs.length - 1].year})`;
  })();

  return (
    <div className="stageEnter">
      <div className="stageHeader">
        <div>
          <div className="eyebrow eyebrowCobalt">
            ETAP 03 / 05 · SKRZYNKA URZĘDNIKA · DECYZJE I TRZY HORYZONTY
          </div>
          <h1 className="stageHeadline">
            Urzędnik decyduje, system przygotowuje dowody i odrzuca duble
          </h1>
          <p className="stageLead">
            Sprawy zostały automatycznie rozdzielone na <strong>rutynowe usterki</strong>{" "}
            (zatwierdzane zbiorczo) oraz <strong>wnioski o zmianę organizacji</strong> (wymagające
            indywidualnej decyzji z trzema horyzontami działań).
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className="btn"
            onClick={() => setThOpen(true)}
          >
            <SlidersHorizontal size={15} /> Progi tworzenia spraw
          </button>
          <button
            type="button"
            className="btn btnPrimary"
            disabled={busy}
            onClick={refreshInbox}
          >
            <RefreshCw size={15} /> Odśwież skrzynkę
          </button>
        </div>
      </div>

      {/* Role nudge if user is currently Analyst */}
      {!writable && (
        <div
          className="cardFlat"
          style={{
            marginBottom: 16,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            borderColor: "#c9ddf6",
            background: "var(--cobalt-soft)",
          }}
        >
          <div style={{ fontSize: "0.85rem", color: "var(--cobalt)" }}>
            <strong>Tryb podglądu (Analityk):</strong> aby zatwierdzać sprawy, edytować progi lub
            akceptować usterki zbiorczo, przełącz się na rolę <strong>Urzędnik · demo</strong>.
          </div>
          {onSwitchToOfficer && (
            <button
              type="button"
              className="btn btnSm btnCobalt"
              onClick={onSwitchToOfficer}
            >
              Przełącz na Urzędnik · demo
            </button>
          )}
        </div>
      )}

      {/* Top Segmented Mode Bar */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          marginBottom: 16,
          flexWrap: "wrap",
        }}
      >
        <div className="segmented" role="tablist" aria-label="Typ spraw w skrzynce">
          <button
            type="button"
            role="tab"
            aria-selected={kind === "request"}
            className={kind === "request" ? "segActive" : ""}
            onClick={() => {
              setKind("request");
              setPicked([]);
            }}
          >
            Wnioski ({counts.request})
            <span className="pill pillVermilion" style={{ padding: "1px 7px", fontSize: "0.68rem" }}>
              indywidualnie
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={kind === "defect"}
            className={kind === "defect" ? "segActive" : ""}
            onClick={() => {
              setKind("defect");
              setPicked([]);
            }}
          >
            Usterki ({counts.defect})
            <span className="pill pillEmerald" style={{ padding: "1px 7px", fontSize: "0.68rem" }}>
              zbiorczo
            </span>
          </button>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: "0.82rem",
              fontWeight: 600,
              color: "var(--ink-secondary)",
            }}
          >
            Status
            <select
              aria-label="Filtr statusu"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPicked([]);
              }}
            >
              <option value="">Wszystkie</option>
              <option value="new">Nowa</option>
              <option value="approved">Zatwierdzona</option>
              <option value="rejected">Odrzucona</option>
            </select>
          </label>
        </div>
      </div>

      {/* MASTER-DETAIL WORKSPACE */}
      <div className="masterDetail">
        {/* LEFT QUEUE */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {pickable && selectable.length > 0 && (
            <div
              className="cardFlat"
              style={{
                padding: "10px 14px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
              }}
            >
              <button
                type="button"
                className="btnGhost btnSm"
                style={{ padding: "0 4px" }}
                onClick={toggleAll}
              >
                {picked.length === selectable.length
                  ? "Odznacz wszystkie"
                  : `Zaznacz wszystkie nowe (${selectable.length})`}
              </button>
              <button
                type="button"
                className="btn btnSm btnEmerald"
                disabled={busy || picked.length === 0}
                onClick={() => setBatchModalOpen(true)}
              >
                <Check size={14} /> Zatwierdź zaznaczone ({picked.length})
              </button>
            </div>
          )}

          <div className="queueList">
            {items.length === 0 ? (
              <div className="cardFlat" style={{ textAlign: "center", padding: 32 }}>
                <p style={{ color: "var(--ink-muted)" }}>Brak spraw spełniających filtr.</p>
              </div>
            ) : (
              items.map((it) => {
                const active = passport?.id === it.id;
                return (
                  <div
                    key={it.id}
                    className={`queueCard ${active ? "queueCardActive" : ""}`}
                    onClick={() => void fetchPassport(it.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        void fetchPassport(it.id);
                      }
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: 8,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 9 }}>
                        {pickable && it.status === "new" && (
                          <input
                            type="checkbox"
                            style={{ marginTop: 3 }}
                            aria-label={"Zaznacz: " + it.title}
                            checked={picked.includes(it.id)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => togglePick(it.id)}
                          />
                        )}
                        <div>
                          <div style={{ fontWeight: 700, fontSize: "0.9rem", lineHeight: 1.3 }}>
                            {it.title}
                          </div>
                          <div style={{ fontSize: "0.76rem", color: "var(--ink-muted)", marginTop: 2 }}>
                            {it.address} · {it.district}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`pill ${
                          it.status === "approved"
                            ? "pillEmerald"
                            : it.status === "rejected"
                              ? "pillVermilion"
                              : "pillNeutral"
                        }`}
                      >
                        {statusLabels[it.status]}
                      </span>
                    </div>

                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      <span className="pill pillAmber mono">
                        {fmtNum(it.report_count)} zgłoszeń
                      </span>
                      {(it.sor_cases ?? 0) > 0 && (
                        <span className="pill pillVermilion mono">
                          <ShieldAlert size={12} /> {it.sor_cases} SOR
                        </span>
                      )}
                      <span
                        style={{
                          marginLeft: "auto",
                          fontSize: "0.73rem",
                          color: "var(--cobalt)",
                          fontWeight: 600,
                        }}
                      >
                        → {it.recipient}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT FOCUSED PASSPORT */}
        <div>
          {loadingPassport && !passport ? (
            <div className="card" style={{ padding: 48, textAlign: "center" }}>
              Wczytywanie paszportu sprawy…
            </div>
          ) : !passport ? (
            <div className="card" style={{ padding: 48, textAlign: "center", color: "var(--ink-muted)" }}>
              Wybierz sprawę z listy po lewej, aby otworzyć jej pełny paszport decyzyjny.
            </div>
          ) : (
            <article className="card stageEnter" key={passport.id}>
              {/* Passport Top Bar */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 12,
                  paddingBottom: 16,
                  borderBottom: "1px solid var(--rule)",
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div className="eyebrow eyebrowCobalt">
                    PASZPORT SPRAWY · {passport.kind === "request" ? "WNIOSEK SYSTEMOWY" : "USTERKA"} ·{" "}
                    PROMIEŃ {passport.radius_m ?? 20} M
                  </div>
                  <h2
                    className="serif"
                    style={{ fontSize: "1.9rem", lineHeight: 1.12, marginTop: 6 }}
                  >
                    {passport.title}
                  </h2>
                  <div style={{ fontSize: "0.84rem", color: "var(--ink-secondary)", marginTop: 4 }}>
                    {passport.address} · {passport.district} · okres{" "}
                    <span className="mono">
                      {fmtDate(passport.first_at)} – {fmtDate(passport.last_at)}
                    </span>
                  </div>
                </div>
                <span
                  className={`pill ${
                    passport.status === "approved"
                      ? "pillEmerald"
                      : passport.status === "rejected"
                        ? "pillVermilion"
                        : "pillCobalt"
                  }`}
                  style={{ fontSize: "0.78rem", padding: "5px 12px" }}
                >
                  {statusLabels[passport.status]}
                </span>
              </div>

              {/* Why Case Triggered + Key Metrics */}
              <div
                className="cardFlat"
                style={{
                  marginTop: 16,
                  display: "grid",
                  gridTemplateColumns: "1.6fr repeat(3, minmax(0, 1fr))",
                  gap: 14,
                  alignItems: "center",
                }}
              >
                <div>
                  <div className="eyebrow">DLACZEGO SPRAWA POWSTAŁA</div>
                  <p style={{ fontSize: "0.83rem", marginTop: 4, lineHeight: 1.45 }}>
                    {passport.threshold_reason}
                  </p>
                </div>
                <div>
                  <div className="eyebrow">ZGŁOSZENIA</div>
                  <div className="mono" style={{ fontSize: "1.45rem", fontWeight: 700, marginTop: 2 }}>
                    {fmtNum(passport.report_count)}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                    poparcie: {fmtNum(passport.support_sum)}
                  </div>
                </div>
                <div>
                  <div className="eyebrow" style={{ color: "var(--vermilion)" }}>
                    SOR (100 M)
                  </div>
                  <div
                    className="mono"
                    style={{
                      fontSize: "1.45rem",
                      fontWeight: 700,
                      marginTop: 2,
                      color: (passport.sor_cases ?? 0) > 0 ? "var(--vermilion)" : "var(--ink)",
                    }}
                  >
                    {fmtNum(passport.sor_cases ?? 0)}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                    przypadków urazów
                  </div>
                </div>
                <div>
                  <div className="eyebrow">ROWERY / DOBĘ</div>
                  <div className="mono" style={{ fontSize: "1.45rem", fontWeight: 700, marginTop: 2, color: "var(--cobalt)" }}>
                    {passport.counters[0] ? fmtNum(passport.counters[0].daily_avg) : "—"}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                    {passport.counters[0] ? `${passport.counters[0].distance_m} m stąd` : "brak licznika"}
                  </div>
                </div>
              </div>

              {/* TWO JURY CHARTS SIDE BY SIDE: Escalation Curve + Handler vs Recipient */}
              <div className="grid12" style={{ marginTop: 16 }}>
                <div className="cardFlat col6">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 10,
                    }}
                  >
                    <div className="eyebrow">
                      <TrendingUp size={13} /> DYNAMIKA NARASTANIA (LATA)
                    </div>
                    {growthLabel && (
                      <span className="pill pillVermilion mono" style={{ fontSize: "0.7rem" }}>
                        {growthLabel}
                      </span>
                    )}
                  </div>
                  <div style={{ width: "100%", height: 175 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={passport.years}
                        margin={{ top: 6, right: 12, left: -18, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="escalateGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#c8342a" stopOpacity={0.28} />
                            <stop offset="95%" stopColor="#c8342a" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e1d8" vertical={false} />
                        <XAxis
                          dataKey="year"
                          tick={{ fontSize: 11, fill: "#575d69", fontFamily: "var(--font-mono)" }}
                          axisLine={{ stroke: "#dfdcd3" }}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: "#757c8a", fontFamily: "var(--font-mono)" }}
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
                          formatter={(v) => [`${v} zgłoszeń`, "Rok"]}
                        />
                        <Area
                          type="monotone"
                          dataKey="count"
                          stroke="#c8342a"
                          strokeWidth={2.5}
                          fill="url(#escalateGrad)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="cardFlat col6" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
                  <div>
                    <div className="eyebrow" style={{ marginBottom: 8 }}>
                      KTO GASIŁ OBJAWY VS WŁAŚCIWY ADRESAT
                    </div>
                    <div style={{ width: "100%", height: 96 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={passport.handlers}
                          layout="vertical"
                          margin={{ top: 0, right: 14, left: 0, bottom: 0 }}
                        >
                          <XAxis type="number" hide />
                          <YAxis
                            type="category"
                            dataKey="name"
                            width={145}
                            tick={{ fontSize: 11, fill: "#11151c" }}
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
                            formatter={(v) => [`${v} zgłoszeń`, "Obsługiwał"]}
                          />
                          <Bar dataKey="count" radius={[0, 5, 5, 0]} barSize={14}>
                            {passport.handlers.map((_, i) => (
                              <Cell key={i} fill={i === 0 ? "#c2740a" : "#b8b4a8"} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div
                    style={{
                      marginTop: 8,
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "var(--cobalt-soft)",
                      border: "1px solid #c9ddf6",
                    }}
                  >
                    <div className="eyebrow eyebrowCobalt">REKOMENDOWANY ADRESAT</div>
                    <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--cobalt)", marginTop: 2 }}>
                      {passport.recipient}
                    </div>
                    <div style={{ fontSize: "0.75rem", color: "#2b4a76", marginTop: 2, lineHeight: 1.4 }}>
                      {passport.recipient_reason}
                    </div>
                  </div>
                </div>
              </div>

              {/* Clinical SOR Evidence Strip (if any) */}
              {passport.sor && passport.sor.examples.length > 0 && (
                <div className="cardClinical" style={{ marginTop: 16 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                      marginBottom: 10,
                    }}
                  >
                    <div className="eyebrow eyebrowClinical">
                      <Activity size={13} /> POWIĄZANE ZDARZENIA SOR W PROMIENIU 100 M (BEZ PII)
                    </div>
                    <span className="pill pillClinical mono">
                      {passport.sor.cases} przypadków · {passport.sor.dataset}
                    </span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 8 }}>
                    {passport.sor.examples.map((ex, i) => (
                      <div
                        key={i}
                        style={{
                          background: "#ffffff",
                          border: "1px solid #e2d8fd",
                          borderRadius: 8,
                          padding: "10px 12px",
                        }}
                      >
                        <div style={{ fontWeight: 650, fontSize: "0.82rem" }}>{ex.label}</div>
                        <div
                          className="mono"
                          style={{ fontSize: "0.72rem", color: "var(--clinical)", marginTop: 4 }}
                        >
                          {ex.vehicle} · {ex.mechanism} · {fmtDate(ex.contact_date)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* THREE HORIZONS MATRIX — THE CENTERPIECE */}
              <div style={{ marginTop: 20 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    marginBottom: 10,
                  }}
                >
                  <div>
                    <div className="eyebrow">MATRYCA DECYZYJNA · WERYFIKACJA PRZEZ MAPĘ OSM</div>
                    <h3 style={{ fontSize: "1.06rem", fontWeight: 700, marginTop: 2 }}>
                      Trzy horyzonty działań
                    </h3>
                  </div>
                  {passport.counters[0] && (
                    <span className="pill pillCobalt mono">
                      <Bike size={13} /> {passport.counters[0].name}: {fmtNum(passport.counters[0].daily_avg)}/dzień
                    </span>
                  )}
                </div>

                <div className="horizonGrid">
                  {horizonMeta.map((h) => {
                    const list = passport.horizons[h.key] ?? [];
                    return (
                      <div className="horizonCol" key={h.key}>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "baseline",
                            paddingBottom: 8,
                            borderBottom: "1px solid var(--rule)",
                          }}
                        >
                          <h4 style={{ fontSize: "0.9rem", fontWeight: 700 }}>
                            <span className="mono" style={{ color: "var(--ink-muted)", marginRight: 6 }}>
                              {h.num}
                            </span>
                            {h.name}
                          </h4>
                          <span className="mono" style={{ fontSize: "0.69rem", color: "var(--ink-muted)" }}>
                            {h.span}
                          </span>
                        </div>

                        {list.length === 0 ? (
                          <div style={{ fontSize: "0.78rem", color: "var(--ink-muted)", padding: "8px 0" }}>
                            Brak działań w tym horyzoncie.
                          </div>
                        ) : (
                          list.map((x, idx) => {
                            const isRej = x.status === "rejected";
                            const isJust = x.status === "justified";
                            return (
                              <div
                                key={idx}
                                className={`horizonItem ${isRej ? "horizonItemRejected" : ""}`}
                              >
                                {isRej ? (
                                  <span className="rejectedStamp">
                                    <Ban size={11} /> ODRZUCONE PRZEZ MAPĘ
                                  </span>
                                ) : isJust ? (
                                  <span className="justifiedStamp">
                                    <CheckCircle2 size={11} /> ZASADNE
                                  </span>
                                ) : (
                                  <span className="pill pillNeutral mono" style={{ alignSelf: "flex-start", fontSize: "0.66rem" }}>
                                    PROPONOWANE
                                  </span>
                                )}
                                <div
                                  style={{
                                    fontWeight: 700,
                                    fontSize: "0.84rem",
                                    lineHeight: 1.35,
                                    textDecoration: isRej ? "line-through" : "none",
                                    color: isRej ? "#7c211b" : "var(--ink)",
                                  }}
                                >
                                  {x.title}
                                </div>
                                <div style={{ fontSize: "0.76rem", color: "var(--ink-secondary)", lineHeight: 1.45 }}>
                                  {x.reason}
                                </div>
                                <div className="mono" style={{ fontSize: "0.69rem", color: "var(--ink-muted)" }}>
                                  Jednostka: {x.unit}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Audit History mini-strip */}
              {passport.history.length > 0 && (
                <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--rule)" }}>
                  <div className="eyebrow" style={{ marginBottom: 8 }}>
                    <Clock size={12} /> ŚLAD AUDYTOWY SPRAWY
                  </div>
                  <div style={{ display: "grid", gap: 6 }}>
                    {passport.history.slice(-3).map((h, i) => (
                      <div
                        key={i}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 10,
                          fontSize: "0.78rem",
                          color: "var(--ink-secondary)",
                        }}
                      >
                        <span>
                          <strong>{h.action}</strong> — {h.reason ?? "—"}
                        </span>
                        <span className="mono" style={{ color: "var(--ink-muted)", whiteSpace: "nowrap" }}>
                          {h.actor} · {fmtDate(h.at)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* DECISION BAR -> PROGRESS TO STAGE 04 */}
              <div
                style={{
                  marginTop: 20,
                  paddingTop: 16,
                  borderTop: "1px solid var(--rule-strong)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {writable && passport.status === "new" && (
                    <>
                      <button
                        type="button"
                        className="btn btnEmerald"
                        disabled={busy}
                        onClick={() => {
                          setDecisionReason("Potwierdzam zasadność i właściwość adresata.");
                          setDecisionModal("approved");
                        }}
                      >
                        <Check size={15} /> Zatwierdź sprawę
                      </button>
                      <button
                        type="button"
                        className="btn btnDanger"
                        disabled={busy}
                        onClick={() => {
                          setDecisionReason("");
                          setDecisionModal("rejected");
                        }}
                      >
                        <XCircle size={15} /> Odrzuć
                      </button>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btnPrimary"
                  onClick={() => onOpenLetter(passport)}
                >
                  <FileText size={15} /> Podgląd Pisma A4 i Eksport (Etap 04){" "}
                  <ArrowRight size={15} />
                </button>
              </div>
            </article>
          )}
        </div>
      </div>

      {/* CUSTOM MODAL: Thresholds */}
      <Modal
        open={thOpen}
        kicker="KONFIGURACJA REGUŁ MIASTA"
        title="Progi automatycznego tworzenia spraw"
        onClose={() => setThOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setThOpen(false)}>
              Anuluj
            </button>
            {writable && (
              <button
                type="button"
                className="btn btnPrimary"
                disabled={busy}
                onClick={saveThresholds}
              >
                Zapisz progi i przelicz
              </button>
            )}
          </>
        }
      >
        <p style={{ fontSize: "0.86rem", color: "var(--ink-secondary)", marginBottom: 16 }}>
          {settings?.note ??
            "Miasto samodzielnie ustala, od jakiej liczby powtarzalnych zgłoszeń lub urazów SOR skupisko staje się formalną sprawą w skrzynce."}
        </p>
        <div style={{ display: "grid", gap: 14 }}>
          <label style={{ display: "grid", gap: 6, fontSize: "0.84rem", fontWeight: 600 }}>
            Usterka: minimalna liczba zgłoszeń w skupisku
            <input
              type="number"
              min={0}
              value={th.dm}
              disabled={!writable || busy}
              onChange={(e) => setTh({ ...th, dm: e.target.value })}
            />
          </label>
          <label style={{ display: "grid", gap: 6, fontSize: "0.84rem", fontWeight: 600 }}>
            Wniosek o zmianę: minimalna liczba zgłoszeń
            <input
              type="number"
              min={0}
              value={th.rm}
              disabled={!writable || busy}
              onChange={(e) => setTh({ ...th, rm: e.target.value })}
            />
          </label>
          <label style={{ display: "grid", gap: 6, fontSize: "0.84rem", fontWeight: 600 }}>
            Wniosek o zmianę: minimalna liczba zdarzeń SOR (100 m)
            <input
              type="number"
              min={0}
              value={th.rs}
              disabled={!writable || busy}
              onChange={(e) => setTh({ ...th, rs: e.target.value })}
            />
          </label>
        </div>
      </Modal>

      {/* CUSTOM MODAL: Batch Approve Defects */}
      <Modal
        open={batchModalOpen}
        kicker="ZATWIERDZANIE ZBIORCZE USTEREK"
        title={`Zatwierdzić ${picked.length} rutynowe usterki jednym zleceniem?`}
        onClose={() => setBatchModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setBatchModalOpen(false)}>
              Anuluj
            </button>
            <button
              type="button"
              className="btn btnEmerald"
              disabled={busy}
              onClick={confirmBatchApprove}
            >
              <Check size={15} /> Zatwierdź zbiorczo ({picked.length})
            </button>
          </>
        }
      >
        <p style={{ fontSize: "0.86rem", color: "var(--ink-secondary)", marginBottom: 12 }}>
          Wyłącznie rutynowe usterki bez powiązanych wniosków o przebudowę mogą być zatwierdzane
          zbiorczo. Każda zostanie zapisana w rejestrze audytowym z Twoim identyfikatorem.
        </p>
        <div style={{ display: "grid", gap: 6 }}>
          {items
            .filter((i) => picked.includes(i.id))
            .map((i) => (
              <div key={i.id} className="cardFlat" style={{ padding: "8px 12px", fontSize: "0.83rem" }}>
                <strong>{i.title}</strong>
                <div style={{ fontSize: "0.74rem", color: "var(--ink-muted)" }}>
                  Adresat: {i.recipient} · {i.report_count} zgłoszeń
                </div>
              </div>
            ))}
        </div>
      </Modal>

      {/* CUSTOM MODAL: Individual Approve / Reject Reason */}
      <Modal
        open={decisionModal !== null}
        kicker="DECYZJA INDYWIDUALNA · REJESTR AUDYTOWY"
        title={
          decisionModal === "approved"
            ? "Zatwierdzenie wniosku systemowego"
            : "Odrzucenie sprawy ze skrzynki"
        }
        onClose={() => setDecisionModal(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setDecisionModal(null)}>
              Anuluj
            </button>
            <button
              type="button"
              className={`btn ${decisionModal === "approved" ? "btnEmerald" : "btnDanger"}`}
              disabled={busy || decisionReason.trim().length < 3}
              onClick={submitDecision}
            >
              {decisionModal === "approved" ? "Potwierdź zatwierdzenie" : "Potwierdź odrzucenie"}
            </button>
          </>
        }
      >
        <p style={{ fontSize: "0.85rem", color: "var(--ink-secondary)", marginBottom: 12 }}>
          Sprawa: <strong>{passport?.title}</strong>
        </p>
        <label style={{ display: "grid", gap: 6, fontSize: "0.84rem", fontWeight: 600 }}>
          Uzasadnienie decyzji (zostanie zapisane w historii sprawy)
          <textarea
            rows={4}
            placeholder="Wpisz uzasadnienie (min. 3 znaki)…"
            value={decisionReason}
            onChange={(e) => setDecisionReason(e.target.value)}
          />
        </label>
      </Modal>
    </div>
  );
}
