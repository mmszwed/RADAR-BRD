"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  FileText,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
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
  most_urgent?: boolean;
  evidence_grade?: "A" | "B" | "C" | "E";
};

export type InboxDoc = {
  number: string;
  date: string;
  recipient: string;
  recipient_contact?: {
    office?: string;
    address: string;
    email?: string;
    delivery_address?: string;
    url: string;
  } | null;
  requested_actions?: string[];
  requested_reply?: string;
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
  urgency?: { score: number; level: string; parts: { key: string; name: string; points: number; max: number; detail: string }[] } | null;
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

const horizonCols = [
  { key: "immediate" as const, name: "Doraźne" },
  { key: "organizational" as const, name: "Organizacyjne" },
  { key: "infrastructure" as const, name: "Infrastrukturalne" },
];

const fmtNum = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pl-PL");

export function InboxPanel({
  api,
  ds,
  role,
  selectedId,
  initialHint,
  onCountsChange,
  onSelectPassport,
  onOpenLetter,
  onSwitchToOfficer,
}: {
  api: Api;
  token: string;
  ds: string | null;
  role: string;
  selectedId?: string | null;
  initialHint?: string | null;
  onCountsChange?: (c: { defect: number; request: number }) => void;
  onSelectPassport?: (passport: InboxPassport) => void;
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

  const [th, setTh] = useState({ dm: "10", rm: "25", rs: "1" });
  const [thOpen, setThOpen] = useState(false);

  const [picked, setPicked] = useState<string[]>([]);
  const [batchModalOpen, setBatchModalOpen] = useState(false);

  const [passport, setPassport] = useState<InboxPassport | null>(null);
  const [decisionModal, setDecisionModal] = useState<"approved" | "rejected" | null>(null);
  const [decisionReason, setDecisionReason] = useState("");

  const reload = () => setSerial((s) => s + 1);
  const onCountsRef = useRef(onCountsChange);
  const onSelectRef = useRef(onSelectPassport);
  const hintAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    onCountsRef.current = onCountsChange;
  }, [onCountsChange]);
  useEffect(() => {
    onSelectRef.current = onSelectPassport;
  }, [onSelectPassport]);

  const fetchPassport = useCallback(
    async (id: string) => {
      try {
        const p = await api<InboxPassport>("/inbox/" + id);
        setPassport(p);
        onSelectRef.current?.(p);
      } catch (e) {
        toast.error("Błąd wczytywania sprawy", e instanceof Error ? e.message : "");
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
          // Match hint from Map stage if provided and not yet applied
          const hint = initialHint && hintAppliedRef.current !== initialHint ? initialHint.toLowerCase() : null;
          const hintedItem = hint
            ? r.items.find(
                (x) =>
                  (x.address && hint.includes(x.address.toLowerCase().split(" ")[0])) ||
                  x.title.toLowerCase().includes(hint.split(" ")[0]),
              )
            : null;
          if (hintedItem) {
            hintAppliedRef.current = initialHint ?? null;
            void fetchPassport(hintedItem.id);
            return;
          }
          setPassport((curr) => {
            const preferredId = curr?.id ?? selectedId ?? null;
            if (preferredId && r.items.some((x) => x.id === preferredId)) {
              if (!curr) void fetchPassport(preferredId);
              return curr;
            }
            void fetchPassport(r.items[0].id);
            return curr;
          });
        } else {
          setPassport(null);
        }
      })
      .catch((e: Error) => active && toast.error("Błąd skrzynki", e.message));
    return () => {
      active = false;
    };
  }, [api, kind, status, serial, fetchPassport, toast, initialHint, selectedId]);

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
      toast.success("Skrzynka odświeżona", `Wnioski: ${r.requests} · Usterki: ${r.defects}`);
      reload();
    } catch (e) {
      toast.error("Błąd odświeżania", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  async function saveThresholds() {
    const nums = [th.dm, th.rm, th.rs].map((v) => (v.trim() === "" ? NaN : Number(v)));
    if (nums.some((n) => !Number.isInteger(n) || n < 0)) {
      toast.warning("Niepoprawne wartości", "Wpisz liczby całkowite.");
      return;
    }
    setBusy(true);
    try {
      await api("/inbox/settings", "PUT", {
        defect: { min_reports: nums[0] },
        request: { min_reports: nums[1], min_sor_cases: nums[2] },
      });
      await api("/inbox/rebuild" + (ds ? "?dataset_id=" + encodeURIComponent(ds) : ""), "POST");
      setThOpen(false);
      toast.success("Zapisano progi", "Skrzynka została przeliczona.");
      reload();
    } catch (e) {
      toast.error("Błąd zapisu", e instanceof Error ? e.message : "");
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
      toast.success(`Zatwierdzono ${r.approved.length} usterek`);
      reload();
    } catch (e) {
      toast.error("Błąd zatwierdzania", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  async function submitDecision() {
    if (!passport || !decisionModal || decisionReason.trim().length < 3) return;
    setBusy(true);
    try {
      const updated = await api<InboxPassport>("/inbox/" + passport.id + "/decision", "POST", {
        status: decisionModal,
        reason: decisionReason.trim(),
      });
      setPassport(updated);
      onSelectRef.current?.(updated);
      setItems((prev) =>
        prev.map((x) => (x.id === updated.id ? { ...x, status: updated.status } : x)),
      );
      setDecisionModal(null);
      setDecisionReason("");
      toast.success(
        decisionModal === "approved" ? "Sprawa zatwierdzona" : "Sprawa odrzucona",
        `${updated.address ?? updated.title} — zapisano decyzję.`,
      );
      reload();
    } catch (e) {
      toast.error("Błąd decyzji", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  async function reopenCase() {
    if (!passport) return;
    setBusy(true);
    try {
      const updated = await api<InboxPassport>("/inbox/" + passport.id + "/decision", "POST", {
        status: "new",
        reason: "Przywrócono sprawę do ponownej oceny.",
      });
      setPassport(updated);
      onSelectRef.current?.(updated);
      setItems((prev) =>
        prev.map((x) => (x.id === updated.id ? { ...x, status: updated.status } : x)),
      );
      toast.info("Przywrócono do rozpatrzenia", updated.address ?? updated.title);
      reload();
    } catch (e) {
      toast.error("Nie udało się przywrócić", e instanceof Error ? e.message : "");
    } finally {
      setBusy(false);
    }
  }

  const selectable = items.filter((i) => i.kind === "defect" && i.status === "new");
  const pickable = writable && kind === "defect";
  const togglePick = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const toggleAll = () =>
    setPicked(picked.length === selectable.length ? [] : selectable.map((i) => i.id));

  return (
    <div className="stageEnter">
      <div className="stageHeader" style={{ marginBottom: 16, paddingBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <h1 className="stageHeadline" style={{ marginTop: 0 }}>
            Skrzynka spraw
          </h1>
          <div className="segmented" role="tablist">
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
            </button>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select
            aria-label="Filtr statusu"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPicked([]);
            }}
          >
            <option value="">Wszystkie statusy</option>
            <option value="new">Nowe</option>
            <option value="approved">Zatwierdzone</option>
            <option value="rejected">Odrzucone</option>
          </select>
          <button type="button" className="btn btnSm" onClick={() => setThOpen(true)}>
            <SlidersHorizontal size={14} /> Progi
          </button>
          <button type="button" className="btn btnSm" disabled={busy} onClick={refreshInbox}>
            <RefreshCw size={14} /> Odśwież
          </button>
        </div>
      </div>

      {!writable && onSwitchToOfficer && (
        <div
          className="cardFlat"
          style={{
            marginBottom: 14,
            padding: "10px 14px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ fontSize: "0.84rem" }}>
            Tryb podglądu (Analityk). Do zatwierdzania wymagana jest rola Urzędnika.
          </span>
          <button type="button" className="btn btnSm btnCobalt" onClick={onSwitchToOfficer}>
            Przełącz na Urzędnika
          </button>
        </div>
      )}

      {/* MASTER-DETAIL */}
      <div className="masterDetail">
        {/* LEFT QUEUE */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {pickable && selectable.length > 0 && (
            <div
              className="cardFlat"
              style={{
                padding: "9px 12px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <button type="button" className="btnGhost btnSm" onClick={toggleAll}>
                {picked.length === selectable.length ? "Odznacz" : "Zaznacz nowe"}
              </button>
              <button
                type="button"
                className="btn btnSm btnEmerald"
                disabled={busy || !picked.length}
                onClick={() => setBatchModalOpen(true)}
              >
                <Check size={14} /> Zatwierdź ({picked.length})
              </button>
            </div>
          )}

          {items.map((it) => {
            const active = passport?.id === it.id;
            const borderAccent =
              it.status === "approved"
                ? "3px solid var(--emerald)"
                : it.status === "rejected"
                  ? "3px solid var(--vermilion)"
                  : undefined;
            return (
              <div
                key={it.id}
                className={`queueCard ${active ? "queueCardActive" : ""}`}
                style={{
                  borderLeft: borderAccent,
                  opacity: it.status === "rejected" && !active ? 0.68 : 1,
                }}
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
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                    {pickable && it.status === "new" && (
                      <input
                        type="checkbox"
                        style={{ marginTop: 2 }}
                        checked={picked.includes(it.id)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => togglePick(it.id)}
                      />
                    )}
                    <div>
                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: "0.88rem",
                          textDecoration: it.status === "rejected" ? "line-through" : "none",
                        }}
                      >
                        {it.address}
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "var(--ink-secondary)" }}>
                        {it.problem_label}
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

                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <span className="pill pillAmber mono">{fmtNum(it.report_count)} zgł.</span>
                  {(it.sor_cases ?? 0) > 0 && (
                    <span className="pill pillVermilion mono">{it.sor_cases} SOR</span>
                  )}
                  <span style={{ marginLeft: "auto", fontSize: "0.74rem", color: "var(--ink-muted)" }}>
                    {it.district}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* RIGHT CLEAN PASSPORT */}
        {passport ? (
          <article className="card stageEnter" key={passport.id}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
                paddingBottom: 16,
                borderBottom: "1px solid var(--rule)",
              }}
            >
              <div>
                <h2 className="serif" style={{ fontSize: "1.35rem", lineHeight: 1.2 }}>
                  {passport.title}
                </h2>
                <div style={{ fontSize: "0.84rem", color: "var(--ink-secondary)", marginTop: 4 }}>
                  {passport.district} · Adresat: <strong style={{ color: "var(--cobalt)" }}>{passport.recipient}</strong>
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
              >
                {statusLabels[passport.status]}
              </span>
            </div>

            {/* Recorded Decision Banner (visible immediately after Approve / Reject) */}
            {passport.status !== "new" && (
              <div
                style={{
                  marginTop: 14,
                  padding: "11px 14px",
                  borderRadius: 8,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                  background:
                    passport.status === "approved"
                      ? "var(--emerald-soft)"
                      : "var(--vermilion-soft)",
                  border: `1px solid ${
                    passport.status === "approved" ? "#a9dfca" : "#efb8b4"
                  }`,
                }}
              >
                <div style={{ fontSize: "0.83rem" }}>
                  <strong
                    style={{
                      color:
                        passport.status === "approved"
                          ? "var(--emerald)"
                          : "var(--vermilion)",
                    }}
                  >
                    {passport.status === "approved"
                      ? "Decyzja: Zatwierdzono"
                      : "Decyzja: Odrzucono"}
                  </strong>
                  {passport.history.length > 0 && (
                    <span style={{ color: "var(--ink-secondary)", marginLeft: 8 }}>
                      — {passport.history[passport.history.length - 1].reason}
                    </span>
                  )}
                </div>
                {writable && (
                  <button
                    type="button"
                    className="btn btnSm"
                    disabled={busy}
                    onClick={() => void reopenCase()}
                  >
                    <RotateCcw size={13} /> Przywróć do oceny
                  </button>
                )}
              </div>
            )}

            {/* 3 crisp inline stats */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                gap: 12,
                padding: "14px 0",
                borderBottom: "1px solid var(--rule)",
              }}
            >
              <div>
                <div style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>Zgłoszenia</div>
                <div className="mono" style={{ fontSize: "1.4rem", fontWeight: 700 }}>
                  {fmtNum(passport.report_count)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>Zdarzenia SOR (100 m)</div>
                <div
                  className="mono"
                  style={{
                    fontSize: "1.4rem",
                    fontWeight: 700,
                    color: (passport.sor_cases ?? 0) > 0 ? "var(--vermilion)" : "var(--ink)",
                  }}
                >
                  {fmtNum(passport.sor_cases ?? 0)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>Dotychczasowy realizator</div>
                <div style={{ fontSize: "0.88rem", fontWeight: 600, marginTop: 4 }}>
                  {passport.handlers[0]?.name ?? "—"}
                </div>
              </div>
            </div>

            {/* 1 Clean Trend Chart */}
            {passport.years.length > 1 && (
              <div style={{ marginTop: 18 }}>
                <div style={{ fontSize: "0.82rem", fontWeight: 700, marginBottom: 8 }}>
                  Zgłoszenia w kolejnych latach
                </div>
                <div style={{ width: "100%", height: 155 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={passport.years}
                      margin={{ top: 4, right: 12, left: -20, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#c8342a" stopOpacity={0.22} />
                          <stop offset="95%" stopColor="#c8342a" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#ece9e0" vertical={false} />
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
                        strokeWidth={2.4}
                        fill="url(#trendGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Clean 3 Horizons */}
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: "0.82rem", fontWeight: 700, marginBottom: 10 }}>
                Rekomendowane działania
                {passport.urgency && (
                  <span
                    className="urgentStamp"
                    style={{ marginLeft: 10 }}
                    title={passport.urgency.parts.map((p) => `${p.name}: ${p.points}/${p.max} — ${p.detail}`).join("\n")}
                  >
                    Pilność {passport.urgency.score}/100 · {passport.urgency.level}
                  </span>
                )}
              </div>
              <div className="horizonGrid">
                {horizonCols.map((h) => (
                  <div className="horizonCol" key={h.key}>
                    <h4 style={{ fontSize: "0.84rem", fontWeight: 700 }}>{h.name}</h4>
                    {(passport.horizons[h.key] ?? []).length === 0 ? (
                      <div style={{ fontSize: "0.78rem", color: "var(--ink-muted)" }}>—</div>
                    ) : (
                      passport.horizons[h.key].map((x, idx) => {
                        const isRej = x.status === "rejected";
                        const isJust = x.status === "justified";
                        return (
                          <div
                            key={idx}
                            className={`horizonItem ${isRej ? "horizonItemRejected" : ""}`}
                          >
                            {isRej ? (
                              <span className="rejectedStamp">
                                <Ban size={10} /> NIE SPEŁNIA WARUNKÓW
                              </span>
                            ) : isJust ? (
                              <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                <span className="justifiedStamp">
                                  <CheckCircle2 size={10} /> SPEŁNIA WARUNKI
                                </span>
                                {x.most_urgent && <span className="urgentStamp">NAJPILNIEJSZE</span>}
                                {x.evidence_grade === "E" && <span className="metaTag">ocena ekspercka</span>}
                              </span>
                            ) : null}
                            <div
                              style={{
                                fontWeight: 650,
                                fontSize: "0.82rem",
                                textDecoration: isRej ? "line-through" : "none",
                                color: isRej ? "#7c211b" : "var(--ink)",
                              }}
                            >
                              {x.title}
                            </div>
                            <div style={{ fontSize: "0.75rem", color: "var(--ink-secondary)", lineHeight: 1.4 }}>
                              {x.reason}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Progressive disclosure: Extra details only on click */}
            <details style={{ marginTop: 16, borderTop: "1px solid var(--rule)", paddingTop: 12 }}>
              <summary style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--ink-secondary)" }}>
                Szczegóły: uzasadnienie adresata, SOR ({passport.sor?.cases ?? 0}) i liczniki rowerowe
              </summary>
              <div style={{ marginTop: 10, display: "grid", gap: 10, fontSize: "0.82rem", color: "var(--ink-secondary)" }}>
                <div>
                  <strong>Adresat ({passport.recipient}):</strong> {passport.recipient_reason}
                </div>
                {passport.sor?.examples.length ? (
                  <div>
                    <strong>Powiązane zdarzenia SOR:</strong>{" "}
                    {passport.sor.examples.map((e) => `${e.vehicle} (${e.label})`).join(" · ")}
                  </div>
                ) : null}
                {passport.counters.length > 0 && (
                  <div>
                    <strong>Licznik rowerowy:</strong> {passport.counters[0].name} — śr.{" "}
                    <span className="mono">{fmtNum(passport.counters[0].daily_avg)}</span>/dzień
                  </div>
                )}
              </div>
            </details>

            {/* Clean Decision Bar */}
            <div
              style={{
                marginTop: 18,
                paddingTop: 16,
                borderTop: "1px solid var(--rule-strong)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", gap: 8 }}>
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
                      <Check size={15} /> Zatwierdź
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
                <FileText size={15} /> Otwórz pismo <ArrowRight size={15} />
              </button>
            </div>
          </article>
        ) : (
          <div className="card" style={{ padding: 48, textAlign: "center", color: "var(--ink-muted)" }}>
            Wybierz sprawę z listy.
          </div>
        )}
      </div>

      {/* Modals */}
      <Modal
        open={thOpen}
        title="Progi tworzenia spraw"
        onClose={() => setThOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setThOpen(false)}>Anuluj</button>
            {writable && (
              <button type="button" className="btn btnPrimary" disabled={busy} onClick={saveThresholds}>
                Zapisz progi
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

      <Modal
        open={batchModalOpen}
        title={`Zatwierdzić ${picked.length} usterek?`}
        onClose={() => setBatchModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setBatchModalOpen(false)}>Anuluj</button>
            <button type="button" className="btn btnEmerald" disabled={busy} onClick={confirmBatchApprove}>
              Zatwierdź ({picked.length})
            </button>
          </>
        }
      >
        <div style={{ display: "grid", gap: 6 }}>
          {items.filter((i) => picked.includes(i.id)).map((i) => (
            <div key={i.id} className="cardFlat" style={{ padding: "8px 12px", fontSize: "0.84rem" }}>
              <strong>{i.address}</strong> — {i.problem_label}
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        open={decisionModal !== null}
        title={decisionModal === "approved" ? "Zatwierdzenie sprawy" : "Odrzucenie sprawy"}
        onClose={() => setDecisionModal(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setDecisionModal(null)}>Anuluj</button>
            <button
              type="button"
              className={`btn ${decisionModal === "approved" ? "btnEmerald" : "btnDanger"}`}
              disabled={busy || decisionReason.trim().length < 3}
              onClick={submitDecision}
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
            placeholder="Wpisz powód (min. 3 znaki)…"
            value={decisionReason}
            onChange={(e) => setDecisionReason(e.target.value)}
          />
        </label>
      </Modal>
    </div>
  );
}
