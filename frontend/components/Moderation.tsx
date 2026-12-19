"use client";
import { useEffect, useState } from "react";
import { Api, List, Run, request } from "./api";
type Report = {
  id: string;
  description: string;
  latitude: number;
  longitude: number;
  nearby: number;
  has_photo?: boolean;
};
export function Moderation({
  api,
  token,
  ds,
  run,
}: {
  api: Api;
  token: string;
  ds: string;
  run: Run;
}) {
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const showPhoto = (id: string) =>
    run(async () => {
      const res = await request(token, "/citizen/moderation/" + id + "/photo");
      const href = URL.createObjectURL(await res.blob());
      setPhotos((p) => ({ ...p, [id]: href }));
    });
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
          {r.has_photo &&
            (photos[r.id] ? (
              <p>
                <img
                  src={photos[r.id]}
                  alt="Zdjęcie dołączone przez mieszkańca"
                  style={{ maxWidth: 320, display: "block" }}
                />
              </p>
            ) : (
              <button onClick={() => showPhoto(r.id)}>Pokaż zdjęcie</button>
            ))}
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
