"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  LocateFixed,
  MapPin,
  Search,
  Send,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useToast } from "../../components/ui/ToastProvider";

const CitizenPinMap = dynamic(
  () => import("../../components/CitizenPinMap"),
  {
    ssr: false,
    loading: () => (
      <div
        className="cardFlat"
        style={{ height: 240, display: "grid", placeItems: "center", color: "var(--ink-muted)" }}
      >
        Wczytywanie mapy Poznania…
      </div>
    ),
  },
);

const categories: Record<string, string> = {
  surface: "Nawierzchnia / dziura",
  crossing: "Przejazd / torowisko",
  obstacle: "Przeszkoda / zaparkowany pojazd",
  other: "Inne zagrożenie BRD",
};

const states: Record<string, string> = {
  received: "Przyjęte do weryfikacji w panelu analityka",
  published: "Zweryfikowane i dodane do warstwy miejskiej",
  dismissed: "Zamknięte bez publikacji",
};

export default function Portal() {
  const toast = useToast();
  const [info, setInfo] = useState<{
    case_count: number | null;
    threshold: number;
    available: boolean;
  } | null>(null);
  const [receipt, setReceipt] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const [category, setCategory] = useState("surface");
  const [description, setDescription] = useState("");
  const [lat, setLat] = useState("52.4096");
  const [lon, setLon] = useState("16.9134");
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/v1/public/summary")
      .then((r) => {
        if (!r.ok) throw Error("Portal jest wyłączony.");
        return r.json();
      })
      .then(setInfo)
      .catch((e) => toast.error("Portal niedostępny", e.message));
  }, [toast]);

  async function act(path: string, body: Record<string, unknown>) {
    setBusy(true);
    try {
      const r = await fetch("/api/v1/citizen/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok)
        throw Error(
          path === "status"
            ? "Sprawdź kod odbioru zgłoszenia."
            : "Sprawdź opis (min. 8 znaków) i współrzędne w obszarze Poznania.",
        );
      const data = await r.json();
      if (data.receipt) {
        setReceipt(data.receipt);
        setDescription("");
        clearPhoto();
        toast.success(
          `Zgłoszenie przyjęte · kod ${data.receipt}`,
          "Trafiło do kolejki moderacji w Etapie 05 (bez danych EXIF/GPS zdjęcia).",
        );
      } else {
        toast.info("Status zgłoszenia", states[data.status] ?? data.status);
      }
      setStatus(data.status);
    } catch (e) {
      toast.error(
        "Nie udało się wysłać",
        e instanceof Error ? e.message : "Błąd połączenia.",
      );
    } finally {
      setBusy(false);
    }
  }

  function clearPhoto() {
    setPhoto(null);
    setPhotoPreview(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function onPhoto(file: File | undefined) {
    clearPhoto();
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      toast.warning("Plik jest zbyt duży", "Wybierz zdjęcie mniejsze niż 15 MB.");
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("brak canvas");
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
      const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
      if (b64.length > 3000000) {
        toast.warning("Zdjęcie nadal zbyt duże", "Wybierz inne ujęcie.");
        return;
      }
      setPhoto(b64);
      setPhotoPreview(dataUrl);
      toast.success(
        "Zdjęcie oczyszczone lokalnie",
        "Usunięto metadane aparatu (EXIF/GPS) przed wysłaniem na serwer.",
      );
    } catch {
      toast.error("Błąd odczytu pliku", "Wybierz prawidłowy plik graficzny.");
    }
  }

  function handleCoordInput(axis: "lat" | "lon", raw: string) {
    // Allow pasting full "52.4077, 16.9234" pair into either field
    const pair = raw.match(/(-?\d+[.,]\d+)\s*[,;\s]\s*(-?\d+[.,]\d+)/);
    if (pair) {
      const a = Number(pair[1].replace(",", "."));
      const b = Number(pair[2].replace(",", "."));
      if (Number.isFinite(a) && Number.isFinite(b)) {
        setLat(String(a));
        setLon(String(b));
        toast.info("Ustawiono lokalizację na mapie", `${a.toFixed(5)}, ${b.toFixed(5)}`);
        return;
      }
    }
    const clean = raw.replace(",", ".");
    if (axis === "lat") setLat(clean);
    else setLon(clean);
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      toast.warning("Brak GPS w przeglądarce", "Kliknij miejsce bezpośrednio na mapie.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const la = Number(pos.coords.latitude.toFixed(5));
        const lo = Number(pos.coords.longitude.toFixed(5));
        setLat(String(la));
        setLon(String(lo));
        toast.success("Pobrano lokalizację", `${la}, ${lo} — możesz przesunąć pin na mapie.`);
      },
      () => {
        toast.warning("Nie udało się pobrać GPS", "Kliknij punkt na mapie lub przeciągnij pin.");
      },
      { enableHighAccuracy: true, timeout: 6000 },
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: "var(--canvas)", padding: "24px 16px 64px" }}>
      <div style={{ maxWidth: 960, margin: "0 auto", display: "grid", gap: 18 }}>
        {/* Top bar */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <Link href="/" className="btn btnSm" style={{ textDecoration: "none" }}>
            <ArrowLeft size={14} /> Powrót do Panelu BRD
          </Link>
          <span className="pill pillEmerald">
            <ShieldCheck size={13} /> Prywatność by-design · EXIF/GPS usuwane w telefonie
          </span>
        </div>

        {/* Header */}
        <header className="stageHeader" style={{ marginBottom: 4 }}>
          <div>
            <h1 className="stageHeadline" style={{ marginTop: 0 }}>Portal mieszkańca</h1>
            <p className="stageLead">
              Zgłoś usterkę lub niebezpieczne miejsce na terenie Poznania.
            </p>
          </div>
          {info && (
            <div className="cardFlat" style={{ padding: "12px 16px", minWidth: 210 }}>
              <div style={{ fontSize: "0.74rem", color: "var(--ink-muted)" }}>Przypadki SOR w próbce</div>
              <div className="mono" style={{ fontSize: "1.45rem", fontWeight: 700, marginTop: 2 }}>
                {info.case_count === null ? "Ukryte" : `${info.case_count}`}
              </div>
              <div style={{ fontSize: "0.73rem", color: "var(--ink-muted)" }}>
                {info.case_count === null
                  ? `Próg publikacji: ${info.threshold}`
                  : "Dane zagregowane (bez PII)"}
              </div>
            </div>
          )}
        </header>

        <div className="grid12">
          {/* LEFT: Reporting form */}
          <section className="card col7">
            <div className="eyebrow eyebrowCobalt" style={{ marginBottom: 12 }}>
              NOWE ZGŁOSZENIE DROGOWE
            </div>
            <form
              style={{ display: "grid", gap: 14 }}
              onSubmit={(e) => {
                e.preventDefault();
                void act("reports", {
                  category,
                  description,
                  latitude: Number(lat),
                  longitude: Number(lon),
                  ...(photo ? { photo } : {}),
                });
              }}
            >
              <label style={{ display: "grid", gap: 6, fontSize: "0.84rem", fontWeight: 600 }}>
                Kategoria zagrożenia
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {Object.entries(categories).map(([v, n]) => (
                    <option key={v} value={v}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: "grid", gap: 6, fontSize: "0.84rem", fontWeight: 600 }}>
                Opis miejsca i problemu (pomiń dane osobowe)
                <textarea
                  rows={3}
                  value={description}
                  required
                  minLength={8}
                  maxLength={500}
                  placeholder="np. Głęboka dziura na wjeździe na drogę rowerową przy Moście Teatralnym…"
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>

              {/* Click-to-pin & draggable OpenStreetMap mini-map */}
              <div style={{ display: "grid", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                  <span style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                    <MapPin size={14} style={{ display: "inline", verticalAlign: "-2px" }} /> Kliknij
                    mapę lub przeciągnij pin
                  </span>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btnSm"
                      onClick={useMyLocation}
                    >
                      <LocateFixed size={13} /> Moja lokalizacja
                    </button>
                    {[
                      ["Most Teatralny", "52.4096", "16.9134"],
                      ["Św. Marcin 33", "52.4077", "16.9234"],
                      ["Rondo Kaponiera", "52.4075", "16.91214"],
                    ].map(([name, la, lo]) => (
                      <button
                        key={name}
                        type="button"
                        className="btn btnSm"
                        onClick={() => {
                          setLat(la);
                          setLon(lo);
                        }}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                </div>
                <CitizenPinMap
                  lat={lat ? Number(lat) : null}
                  lon={lon ? Number(lon) : null}
                  onPick={(la, lo) => {
                    setLat(String(la));
                    setLon(String(lo));
                  }}
                />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 600, color: "var(--ink-secondary)" }}>
                    Szerokość geograficzna (możesz poprawić lub wkleić parę)
                    <input
                      className="mono"
                      required
                      type="text"
                      inputMode="decimal"
                      value={lat}
                      onChange={(e) => handleCoordInput("lat", e.target.value)}
                    />
                  </label>
                  <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 600, color: "var(--ink-secondary)" }}>
                    Długość geograficzna
                    <input
                      className="mono"
                      required
                      type="text"
                      inputMode="decimal"
                      value={lon}
                      onChange={(e) => handleCoordInput("lon", e.target.value)}
                    />
                  </label>
                </div>
              </div>

              {/* Photo uploader with instant privacy verification */}
              <div className="cardFlat" style={{ padding: 14 }}>
                <label style={{ display: "grid", gap: 8, fontSize: "0.84rem", fontWeight: 600 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Camera size={15} /> Zdjęcie miejsca (opcjonalnie)
                  </span>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void onPhoto(e.target.files?.[0])}
                  />
                </label>
                <div style={{ fontSize: "0.75rem", color: "var(--ink-muted)", marginTop: 6 }}>
                  Obraz jest przekodowywany lokalnie w przeglądarce — lokalizacja GPS i model
                  aparatu są trwale usuwane przed wysyłką.
                </div>

                {photoPreview && (
                  <div style={{ marginTop: 12, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                    <img
                      src={photoPreview}
                      alt="Podgląd zdjęcia"
                      style={{
                        width: 140,
                        height: 96,
                        objectFit: "cover",
                        borderRadius: 8,
                        border: "1px solid var(--rule-strong)",
                      }}
                    />
                    <div style={{ display: "grid", gap: 6 }}>
                      <span className="pill pillEmerald">
                        <CheckCircle2 size={13} /> EXIF i GPS usunięte lokalnie
                      </span>
                      <button type="button" className="btn btnSm btnDanger" onClick={clearPhoto}>
                        <Trash2 size={13} /> Usuń zdjęcie
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button type="submit" className="btn btnPrimary" disabled={busy}>
                <Send size={15} /> {busy ? "Wysyłanie…" : "Zapisz zgłoszenie"}
              </button>
            </form>
          </section>

          {/* RIGHT: Receipt tracker */}
          <aside className="col5" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <section className="card">
              <div className="eyebrow">ŚLEDZENIE ZGŁOSZENIA</div>
              <h2 style={{ fontSize: "1.1rem", fontWeight: 700, marginTop: 4, marginBottom: 10 }}>
                Sprawdź status kodem odbioru
              </h2>
              <div style={{ display: "grid", gap: 10 }}>
                <label style={{ display: "grid", gap: 5, fontSize: "0.82rem", fontWeight: 600 }}>
                  Kod odbioru (np. POZ-8419)
                  <input
                    className="mono"
                    type="text"
                    value={receipt}
                    placeholder="Wpisz kod…"
                    onChange={(e) => {
                      setReceipt(e.target.value);
                      setStatus("");
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !receipt.trim()}
                  onClick={() => void act("status", { receipt })}
                >
                  <Search size={15} /> Sprawdź status
                </button>
              </div>
              {status && (
                <div
                  role="status"
                  className="cardFlat"
                  style={{
                    marginTop: 14,
                    borderColor: "#b7e5d2",
                    background: "var(--emerald-soft)",
                    color: "var(--emerald)",
                    fontSize: "0.84rem",
                    fontWeight: 600,
                  }}
                >
                  {states[status] ?? status}. Zachowaj kod{" "}
                  <span className="mono">{receipt}</span>.
                </div>
              )}
            </section>

            <section className="cardObsidian">
              <div className="eyebrow" style={{ color: "#93c5fd" }}>
                CO DZIEJE SIĘ PO WYSŁANIU?
              </div>
              <div style={{ display: "grid", gap: 10, marginTop: 12, fontSize: "0.82rem", color: "#d1d5db" }}>
                <div>
                  <strong style={{ color: "#ffffff" }}>1. Czyszczenie prywatności:</strong> zdjęcie
                  traci metadane EXIF/GPS jeszcze w Twojej przeglądarce.
                </div>
                <div>
                  <strong style={{ color: "#ffffff" }}>2. Moderacja analityka:</strong> w Etapie 05
                  analityk widzi sąsiednie zgłoszenia w promieniu 50 m i decyduje o publikacji.
                </div>
                <div>
                  <strong style={{ color: "#ffffff" }}>3. Warstwa miejska:</strong> na mapę trafia
                  wyłącznie kategoria i punkt — zgłoszenie nie zaburza statystyk szpitalnych SOR.
                </div>
              </div>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
