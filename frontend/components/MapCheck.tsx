"use client";
import { ArrowRight, Ban, CheckCircle2, HelpCircle, X } from "lucide-react";

export type CheckItem = {
  code: string;
  title: string;
  candidate_unit: string;
  status: "justified" | "rejected" | "no_check";
  horizon?: "immediate" | "organizational" | "infrastructure";
  evidence_grade?: "A" | "B" | "C" | "E";
  most_urgent?: boolean;
  reason: string;
  check: {
    layer: string;
    label: string;
    radius_m: number;
    rule: string;
  } | null;
  found: { name: string; distance_m: number } | null;
};

export type Urgency = {
  score: number;
  level: string;
  parts: { key: string; name: string; points: number; max: number; detail: string }[];
  note: string;
};

export type CheckResult = {
  problem: string;
  catalog_version: string;
  radius_note: string;
  urgency?: Urgency;
  nearby_note?: string | null;
  items: CheckItem[];
};

export const HORIZON_LABEL: Record<string, string> = {
  immediate: "doraźne",
  organizational: "organizacyjne",
  infrastructure: "infrastruktura",
};

export type CheckState = {
  title: string;
  coords?: { lat: number; lon: number };
  loading: boolean;
  error: string;
  result: CheckResult | null;
};

export default function MapCheck({
  check,
  onClose,
  onGoToInbox,
}: {
  check: CheckState;
  onClose: () => void;
  onGoToInbox?: () => void;
}) {
  const result = check.result;
  const rejected = result?.items.filter((i) => i.status === "rejected").length ?? 0;
  const justified = result?.items.filter((i) => i.status === "justified").length ?? 0;

  return (
    <aside className="mapOverlayRight" aria-label="Sprawdzenie infrastruktury">
      <div
        style={{
          padding: "16px 18px",
          background: "var(--obsidian)",
          color: "#f4f2ec",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
        }}
      >
        <div>
          <div style={{ fontSize: "0.72rem", color: "#93c5fd", fontWeight: 600 }}>
            Weryfikacja OSM (promień 100 m)
          </div>
          <h3 style={{ fontSize: "1.02rem", fontWeight: 700, marginTop: 2 }}>
            {check.title}
          </h3>
        </div>
        <button
          type="button"
          className="iconBtn"
          style={{
            background: "rgba(255,255,255,0.1)",
            borderColor: "rgba(255,255,255,0.2)",
            color: "#ffffff",
          }}
          onClick={onClose}
          aria-label="Zamknij"
        >
          <X size={16} />
        </button>
      </div>

      <div style={{ padding: "14px 16px", overflowY: "auto", flex: 1 }}>
        {check.loading && (
          <p style={{ color: "var(--ink-muted)", padding: "24px 0", textAlign: "center" }}>
            Sprawdzanie warstw OpenStreetMap…
          </p>
        )}
        {check.error && (
          <p role="alert" style={{ color: "var(--vermilion)" }}>
            {check.error}
          </p>
        )}

        {result && (
          <>
            <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              <span className="pill pillEmerald mono">{justified} spełnia warunki</span>
              <span className="pill pillVermilion mono">{rejected} nie spełnia</span>
            </div>
            {result.urgency && (
              <div
                className="urgencyBox"
                title={result.urgency.parts.map((p) => `${p.name}: ${p.points}/${p.max} — ${p.detail}`).join("\n")}
              >
                <strong>Pilność {result.urgency.score}/100</strong> · {result.urgency.level}
                <div className="urgencyParts">
                  {result.urgency.parts.map((p) => (
                    <span key={p.key}>
                      {p.name} {p.points}/{p.max}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {result.nearby_note && (
              <div style={{ fontSize: "0.76rem", color: "var(--ink-secondary)", marginBottom: 12 }}>
                {result.nearby_note}
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
              {result.items.map((item) => {
                const isRej = item.status === "rejected";
                const isJust = item.status === "justified";
                return (
                  <div
                    key={item.code}
                    className={`horizonItem ${isRej ? "horizonItemRejected" : ""}`}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      {isRej ? (
                        <span className="rejectedStamp">
                          <Ban size={11} /> NIE SPEŁNIA WARUNKÓW
                        </span>
                      ) : isJust ? (
                        <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <span className="justifiedStamp">
                            <CheckCircle2 size={11} /> SPEŁNIA WARUNKI
                          </span>
                          {item.most_urgent && <span className="urgentStamp">NAJPILNIEJSZE</span>}
                          {item.horizon && <span className="metaTag">{HORIZON_LABEL[item.horizon]}</span>}
                          {item.evidence_grade === "E" && <span className="metaTag">ocena ekspercka</span>}
                        </span>
                      ) : (
                        <span className="pill pillAmber" style={{ fontSize: "0.68rem", padding: "2px 8px" }}>
                          <HelpCircle size={11} /> Kontrola w terenie
                        </span>
                      )}
                      {item.found && (
                        <span className="mono" style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--vermilion)" }}>
                          {Math.round(item.found.distance_m)} m
                        </span>
                      )}
                    </div>

                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: "0.86rem",
                        textDecoration: isRej ? "line-through" : "none",
                        color: isRej ? "#7c211b" : "var(--ink)",
                      }}
                    >
                      {item.title}
                    </div>

                    <div style={{ fontSize: "0.78rem", color: "var(--ink-secondary)", lineHeight: 1.4 }}>
                      {item.reason}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {onGoToInbox && (
        <div
          style={{
            padding: "12px 16px",
            borderTop: "1px solid var(--rule)",
            background: "var(--surface-subtle)",
          }}
        >
          <button
            type="button"
            className="btn btnPrimary"
            style={{ width: "100%" }}
            onClick={onGoToInbox}
          >
            Przejdź do decyzji <ArrowRight size={15} />
          </button>
        </div>
      )}
    </aside>
  );
}
