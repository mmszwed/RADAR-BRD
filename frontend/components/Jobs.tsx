"use client";
import { useEffect, useState } from "react";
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
  const [rows, setRows] = useState<Job[]>([]),
    [error, setError] = useState(""),
    [seq, setSeq] = useState(0);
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
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, ds, seq]);
  return (
    <section className="panel">
      <div className="split">
        <h2>Zadania ekstrakcji</h2>
        <button onClick={() => setSeq((s) => s + 1)}>Odśwież zadania</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {rows.map((r) => (
        <div className="row" key={r.id}>
          <div className="grow">
            <strong>
              {label(r.status)} · {r.progress}%
            </strong>
            <small>
              {r.provider === "mock" ? "Mock demonstracyjny" : "PCSS Bielik"} ·
              wiersze poprawne: {r.rows_valid}, błędne: {r.rows_invalid}
            </small>
          </div>
          {r.last_error_code && <small>{r.last_error_code}</small>}
          {r.status === "failed" && (
            <button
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
      {!rows.length && <p>Brak zadań w zbiorze.</p>}
    </section>
  );
}
