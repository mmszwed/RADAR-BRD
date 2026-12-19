"use client";
import { useEffect, useState } from "react";
import { Api, List, Run } from "./api";
type Report = {
  id: string;
  description: string;
  latitude: number;
  longitude: number;
  nearby: number;
};
export function Moderation({
  api,
  ds,
  run,
}: {
  api: Api;
  ds: string;
  run: Run;
}) {
  const [rows, setRows] = useState<Report[]>([]),
    [seq, setSeq] = useState(0),
    [err, setErr] = useState("");
  useEffect(() => {
    let active = true;
    api<List<Report>>("/citizen/moderation?dataset_id=" + ds)
      .then((v) => active && setRows(v.items))
      .catch((e) => active && setErr(e.message));
    return () => {
      active = false;
    };
  }, [api, ds, seq]);
  return (
    <section className="panel">
      <div className="split">
        <h2>Zgłoszenia mieszkańców</h2>
        <button onClick={() => setSeq((s) => s + 1)}>Odśwież zgłoszenia</button>
      </div>
      {err && <p role="alert">{err}</p>}
      {!rows.length && <p>Brak zgłoszeń do weryfikacji.</p>}
      {rows.map((r) => (
        <div key={r.id}>
          <p>{r.description}</p>
          <small>
            {r.latitude}, {r.longitude} · zgłoszenia tej kategorii do 50 m:{" "}
            {r.nearby}
          </small>
          <div className="actions">
            {[
              ["published", "Opublikuj punkt z kategorią"],
              ["dismissed", "Zamknij bez publikacji"],
            ].map(([status, title]) => (
              <button
                key={status}
                onClick={() =>
                  run(async () => {
                    await api("/citizen/moderation/" + r.id, "PATCH", {
                      status,
                    });
                    setSeq((s) => s + 1);
                  })
                }
              >
                {title}
              </button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
