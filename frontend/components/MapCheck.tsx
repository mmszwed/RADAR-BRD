"use client";
import {
  AlertCircle,
  ArrowRight,
  Ban,
  CheckCircle2,
  Compass,
  X,
} from "lucide-react";

export type CheckItem = {
  code: string;
  title: string;
  candidate_unit: string;
  status: "justified" | "rejected" | "no_check";
  reason: string;
  check: {
    layer: string;
    label: string;
    radius_m: number;
    rule: string;
  } | null;
  found: { name: string; distance_m: number } | null;
};

export type CheckResult = {
  problem: string;
  catalog_version: string;
  radius_note: string;
  items: CheckItem[];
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
  const rejectedCount =
    result?.items.filter((i) => i.status === "rejected").length ?? 0;
  const justifiedCount =
    result?.items.filter((i) => i.status === "justified").length ?? 0;

  return (
    <aside className="mapOverlayRight" aria-label="Sprawdzenie infrastruktury">
      <div
        style={{
          padding: "16px 18px",
          borderBottom: "1px solid var(--rule)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 10,
          background: "var(--obsidian)",
          color: "#f4f2ec",
        }}
      >
        <div>
          <div className="eyebrow" style={{ color: "#93c5fd" }}>
            <Compass size={12} /> INSPEKTOR MIEJSCA · POSTGIS / OSM
          </div>
          <h3 style={{ fontSize: "1.02rem", fontWeight: 700, marginTop: 4 }}>
            {check.title}
          </h3>
          {check.coords && (
            <div className="mono" style={{ fontSize: "0.72rem", color: "#9ca3af", marginTop: 2 }}>
              {check.coords.lat.toFixed(5)}°N, {check.coords.lon.toFixed(5)}°E
            </div>
          )}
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
          aria-label="Zamknij inspektora"
        >
          <X size={16} />
        </button>
      </div>

      <div style={{ padding: "14px 16px", overflowY: "auto", flex: 1 }}>
        {check.loading && (
          <div style={{ padding: "24px 0", textAlign: "center", color: "var(--ink-muted)" }}>
            Sprawdzanie warstw OSM w promieniu 80–120 m…
          </div>
        )}
        {check.error && (
          <div className="cardFlat" role="alert" style={{ color: "var(--vermilion)" }}>
            {check.error}
          </div>
        )}

        {result && (
          <>
            <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
              <span className="pill pillVermilion mono">
                <Ban size={12} /> {rejectedCount} odrzucone przez mapę
              </span>
              <span className="pill pillEmerald mono">
                <CheckCircle2 size={12} /> {justifiedCount} zasadne
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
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
                          <Ban size={11} /> ODRZUCONE PRZEZ MAPĘ
                        </span>
                      ) : isJust ? (
                        <span className="justifiedStamp">
                          <CheckCircle2 size={11} /> ZASADNE
                        </span>
                      ) : (
                        <span className="pill pillAmber mono" style={{ fontSize: "0.66rem" }}>
                          <AlertCircle size={11} /> KONTROLA W TERENIE
                        </span>
                      )}
                      {item.found && (
                        <span
                          className="mono"
                          style={{
                            fontSize: "0.75rem",
                            fontWeight: 700,
                            color: "var(--vermilion)",
                          }}
                        >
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

                    <div style={{ fontSize: "0.78rem", color: "var(--ink-secondary)", lineHeight: 1.45 }}>
                      {item.reason}
                    </div>

                    <div
                      className="mono"
                      style={{
                        fontSize: "0.7rem",
                        color: "var(--ink-muted)",
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <span>{item.candidate_unit}</span>
                      {item.found && <span>OSM: {item.found.name}</span>}
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              className="mono"
              style={{
                fontSize: "0.7rem",
                color: "var(--ink-muted)",
                marginTop: 14,
                paddingTop: 10,
                borderTop: "1px solid var(--rule)",
              }}
            >
              {result.radius_note} · Katalog {result.catalog_version}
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
            Przejdź do decyzji w Skrzynce (Etap 03) <ArrowRight size={15} />
          </button>
        </div>
      )}
    </aside>
  );
}
