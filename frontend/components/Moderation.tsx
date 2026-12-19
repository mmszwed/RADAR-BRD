"use client";
import { useEffect, useState } from "react";
import {
  Camera,
  Check,
  MapPin,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Api, List, Run, request } from "./api";
import { Modal } from "./ui/Modal";
import { useToast } from "./ui/ToastProvider";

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
  const toast = useToast();
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);
  const [rows, setRows] = useState<Report[]>([]);
  const [seq, setSeq] = useState(0);
  const [err, setErr] = useState("");

  useEffect(() => {
    let active = true;
    api<List<Report>>("/citizen/moderation?dataset_id=" + ds)
      .then((v) => active && setRows(v.items))
      .catch((e) => active && setErr(e.message));
    return () => {
      active = false;
    };
  }, [api, ds, seq]);

  const showPhoto = (r: Report) =>
    run(async () => {
      const res = await request(token, "/citizen/moderation/" + r.id + "/photo");
      const href = URL.createObjectURL(await res.blob());
      setPhotos((p) => ({ ...p, [r.id]: href }));
      setLightbox({ src: href, title: r.description });
    });

  const decide = (id: string, status: "published" | "dismissed") =>
    run(async () => {
      await api("/citizen/moderation/" + id, "PATCH", { status });
      toast.success(
        status === "published"
          ? "Opublikowano punkt na warstwie miejskiej"
          : "Zamknięto zgłoszenie bez publikacji",
        status === "published"
          ? "Na mapę trafiła wyłącznie kategoria i współrzędne (bez treści opisowej)."
          : "Zgłoszenie zarchiwizowane w strefie moderacji.",
      );
      setSeq((s) => s + 1);
    });

  return (
    <section className="card">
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
        <div>
          <div className="eyebrow">PORTAL MIESZKAŃCA · MODERACJA ZDJĘĆ I PUNKTÓW</div>
          <h2 style={{ fontSize: "1.12rem", fontWeight: 700, marginTop: 4 }}>
            Zgłoszenia oczekujące na weryfikację ({rows.length})
          </h2>
        </div>
        <button type="button" className="btn btnSm" onClick={() => setSeq((s) => s + 1)}>
          <RefreshCw size={14} /> Odśwież zgłoszenia
        </button>
      </div>

      {err && (
        <p role="alert" style={{ color: "var(--vermilion)" }}>
          {err}
        </p>
      )}

      {rows.length === 0 ? (
        <div className="cardFlat" style={{ textAlign: "center", padding: 32, color: "var(--ink-muted)" }}>
          Brak nowych zgłoszeń z portalu mieszkańca do moderacji.
        </div>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {rows.map((r) => (
            <div
              key={r.id}
              className="cardFlat"
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(0, 1fr) auto",
                gap: 16,
                alignItems: "center",
              }}
            >
              <div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
                  <span className="pill pillAmber mono">
                    <MapPin size={12} /> {r.latitude.toFixed(4)}, {r.longitude.toFixed(4)}
                  </span>
                  <span className="pill pillNeutral mono">
                    sąsiednie tej kategorii (≤50 m): {r.nearby}
                  </span>
                  {r.has_photo && (
                    <span className="pill pillEmerald">
                      <ShieldCheck size={12} /> Zdjęcie bez EXIF / GPS
                    </span>
                  )}
                </div>
                <p style={{ fontSize: "0.9rem", fontWeight: 600, lineHeight: 1.45 }}>
                  {r.description}
                </p>

                {photos[r.id] && (
                  <div style={{ marginTop: 10 }}>
                    <img
                      src={photos[r.id]}
                      alt="Zdjęcie dołączone przez mieszkańca"
                      style={{
                        maxWidth: 320,
                        borderRadius: 8,
                        border: "1px solid var(--rule-strong)",
                        cursor: "zoom-in",
                        display: "block",
                      }}
                      onClick={() => setLightbox({ src: photos[r.id], title: r.description })}
                    />
                  </div>
                )}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 190 }}>
                {r.has_photo && !photos[r.id] && (
                  <button type="button" className="btn btnSm" onClick={() => showPhoto(r)}>
                    <Camera size={14} /> Pokaż zdjęcie
                  </button>
                )}
                <button
                  type="button"
                  className="btn btnSm btnEmerald"
                  onClick={() => decide(r.id, "published")}
                >
                  <Check size={14} /> Opublikuj punkt
                </button>
                <button
                  type="button"
                  className="btn btnSm btnDanger"
                  onClick={() => decide(r.id, "dismissed")}
                >
                  <XCircle size={14} /> Zamknij bez publikacji
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(lightbox)}
        wide
        kicker="ZDJĘCIE ZGŁOSZENIA · DANE EXIF/GPS USUNIĘTE"
        title={lightbox?.title ?? "Podgląd zdjęcia"}
        onClose={() => setLightbox(null)}
      >
        {lightbox && (
          <img
            src={lightbox.src}
            alt="Zdjęcie dołączone przez mieszkańca"
            style={{ width: "100%", borderRadius: 8, display: "block" }}
          />
        )}
      </Modal>
    </section>
  );
}
