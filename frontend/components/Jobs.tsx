"use client";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Api, List, Run, label } from "./api";

type Job = {
  id: string;
  status: string;
  progress: number;
  provider: string;
  last_error_code: string | null;
  rows_valid: number;
  rows_invalid: number;
};

export function Jobs({ api, ds, run }: { api: Api; ds: string; run: Run }) {
  const [rows, setRows] = useState<Job[]>([]);
  const [error, setError] = useState("");
  const [seq, setSeq] = useState(0);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const data = await api<List<Job>>("/jobs?dataset_id=" + ds);
        if (active) {
          setRows(data.items);
          setError("");
          if (
            data.items.some((r) =>
              ["retry", "running", "pending"].includes(r.status),
            )
          )
            timer = setTimeout(load, 1500);
        }
      } catch (e) {
        if (active)
          setError(e instanceof Error ? e.message : "Błąd połączenia.");
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, ds, seq]);

  return (
    <section className="card">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 12,
        }}
      >
        <div>
          <div className="eyebrow">KOLEJKA WORKERA</div>
          <h3 style={{ fontSize: "1rem", fontWeight: 700, marginTop: 2 }}>
            Zadania ekstrakcji
          </h3>
        </div>
        <button type="button" className="btn btnSm" onClick={() => setSeq((s) => s + 1)}>
          <RefreshCw size={13} /> Odśwież
        </button>
      </div>
      {error && (
        <p role="alert" style={{ color: "var(--vermilion)", fontSize: "0.84rem" }}>
          {error}
        </p>
      )}
      <div style={{ display: "grid", gap: 8 }}>
        {rows.map((r) => (
          <div key={r.id} className="cardFlat" style={{ padding: "12px 14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: "0.86rem" }}>{label(r.status)}</strong>
              <span className="pill pillEmerald mono">{r.progress}%</span>
            </div>
            <div className="mono" style={{ fontSize: "0.74rem", color: "var(--ink-muted)", marginTop: 4 }}>
              {r.provider === "mock" ? "Mock demonstracyjny" : "PCSS Bielik-11B"} · poprawne:{" "}
              {r.rows_valid}, błędne: {r.rows_invalid}
            </div>
            {r.status === "failed" && (
              <button
                type="button"
                className="btn btnSm"
                style={{ marginTop: 8 }}
                onClick={() =>
                  run(async () => {
                    await api("/jobs/" + r.id + "/retry", "POST");
                    setSeq((s) => s + 1);
                  })
                }
              >
                Ponów zadanie
              </button>
            )}
          </div>
        ))}
        {!rows.length && (
          <p style={{ color: "var(--ink-muted)", fontSize: "0.84rem" }}>
            Brak zadań w zbiorze.
          </p>
        )}
      </div>
    </section>
  );
}
