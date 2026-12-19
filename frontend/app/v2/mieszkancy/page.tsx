"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Car,
  CheckCircle2,
  Contrast,
  LocateFixed,
  MapPin,
  Search,
  Send,
  ShieldCheck,
  TrainTrack,
  Trash2,
  Wrench,
} from "lucide-react";
import { useToast } from "../../../components/ui/ToastProvider";

const CitizenPinMap = dynamic(
  () => import("../../../components/CitizenPinMap"),
  {
    ssr: false,
    loading: () => (
      <div style={{ flex: 1, display: "grid", placeItems: "center", color: "#4f6478" }}>
        Wczytywanie mapy OpenStreetMap…
      </div>
    ),
  },
);

const CATEGORIES = [
  { id: "surface", name: "Nawierzchnia", sub: "Dziura, uskok, chodnik", icon: Wrench },
  { id: "crossing", name: "Przejazd / tory", sub: "Torowisko, przejście", icon: TrainTrack },
  { id: "obstacle", name: "Pojazd / przeszkoda", sub: "Zastawiony chodnik", icon: Car },
  { id: "other", name: "Inne zagrożenie", sub: "Oznakowanie, oświetlenie", icon: AlertTriangle },
];

const STATES: Record<string, string> = {
  received: "Przyjęte do weryfikacji w panelu miejskim",
  published: "Zweryfikowane i dodane do warstwy miejskiej",
  dismissed: "Zamknięte bez publikacji",
};

export default function V2CitizenPortal() {
  const toast = useToast();
  const [highContrast, setHighContrast] = useState(false);
  const [tab, setTab] = useState<"report" | "status">("report");

  const [info, setInfo] = useState<{
    case_count: number | null;
    threshold: number;
    available: boolean;
  } | null>(null);

  const [category, setCategory] = useState("surface");
  const [description, setDescription] = useState("");
  const [lat, setLat] = useState("52.4096");
  const [lon, setLon] = useState("16.9134");
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [receipt, setReceipt] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/v1/public/summary")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setInfo(d))
      .catch(() => undefined);
  }, []);

  function clearPhoto() {
    setPhoto(null);
    setPhotoPreview(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function onPhoto(file: File | undefined) {
    clearPhoto();
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      toast.warning("Plik zbyt duży", "Maksymalny rozmiar zdjęcia to 15 MB.");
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
      setPhoto(b64);
      setPhotoPreview(dataUrl);
      toast.success("Zdjęcie oczyszczone lokalnie", "Usunięto metadane EXIF i GPS.");
    } catch {
      toast.error("Błąd odczytu zdjęcia", "Wybierz prawidłowy plik graficzny.");
    }
  }

  function handleCoordInput(axis: "lat" | "lon", raw: string) {
    const pair = raw.match(/(-?\d+[.,]\d+)\s*[,;\s]\s*(-?\d+[.,]\d+)/);
    if (pair) {
      const a = Number(pair[1].replace(",", "."));
      const b = Number(pair[2].replace(",", "."));
      if (Number.isFinite(a) && Number.isFinite(b)) {
        setLat(String(a));
        setLon(String(b));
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
        toast.success("Ustawiono pozycję GPS", `${la}, ${lo}`);
      },
      () => toast.warning("Nie udało się pobrać GPS", "Wskaż punkt na mapie."),
      { enableHighAccuracy: true, timeout: 6000 },
    );
  }

  async function submitApi(path: string, body: Record<string, unknown>) {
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
            ? "Nie znaleziono kodu odbioru."
            : "Sprawdź opis (min. 8 znaków) i współrzędne w Poznaniu.",
        );
      const data = await r.json();
      if (data.receipt) {
        setReceipt(data.receipt);
        setDescription("");
        clearPhoto();
        setTab("status");
        toast.success(`Zgłoszenie przyjęte · ${data.receipt}`, "Trafiło do moderacji w Strefie SOR.");
      } else {
        toast.info("Status zgłoszenia", STATES[data.status] ?? data.status);
      }
      setStatus(data.status);
    } catch (e) {
      toast.error("Błąd", e instanceof Error ? e.message : "Błąd połączenia.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`v2Shell ${highContrast ? "v2Contrast" : ""}`}>
      {/* POZNAŃ SMART CITY HEADER */}
      <header className="v2Topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Link href="/v2" className="v2BtnTop" style={{ textDecoration: "none" }}>
            <ArrowLeft size={13} /> Panel BRD
          </Link>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <strong style={{ fontSize: "1.02rem", letterSpacing: "-0.02em" }}>
              POZnan<span style={{ color: "#ffd54f" }}>*</span>
            </strong>
            <span style={{ fontSize: "0.78rem", opacity: 0.9 }}>
              Smart City · Portal mieszkańca
            </span>
          </div>
          {info && (
            <div className="v2StatStrip">
              <div className="v2StatCell">
                <span>Agregat SOR</span>
                <strong className="mono">
                  {info.case_count === null ? "Ukryte" : `${info.case_count}`}
                </strong>
              </div>
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            className="v2BtnTop"
            onClick={() => setHighContrast((c) => !c)}
          >
            <Contrast size={13} /> WCAG
          </button>
          <Link href="/mieszkancy" className="v2BtnTop" style={{ textDecoration: "none" }}>
            Wersja /
          </Link>
        </div>
      </header>

      {/* FULL-HEIGHT SPLIT: LEFT INTERACTIVE OSM PIN MAP | RIGHT SMART CITY FORM */}
      <div className="v2Body">
        <div className="v2MapPane">
          <div style={{ flex: 1, position: "relative" }}>
            <CitizenPinMap
              fullHeight
              lat={lat ? Number(lat) : null}
              lon={lon ? Number(lon) : null}
              onPick={(la, lo) => {
                setLat(String(la));
                setLon(String(lo));
              }}
            />

            {/* Top-left Poznań quick shortcuts + GPS */}
            <div
              style={{
                position: "absolute",
                top: 12,
                left: 12,
                zIndex: 10,
                display: "flex",
                gap: 6,
                flexWrap: "wrap",
              }}
            >
              <button type="button" className="v2Btn v2BtnSolid" onClick={useMyLocation}>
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
                  className="v2Btn"
                  onClick={() => {
                    setLat(la);
                    setLon(lo);
                  }}
                >
                  <MapPin size={12} color="var(--pzn-red)" /> {name}
                </button>
              ))}
            </div>
          </div>

          <div className="v2MapFooter" style={{ justifyContent: "space-between" }}>
            <span style={{ fontSize: "0.78rem", color: "#4f6478" }}>
              Kliknij mapę lub przeciągnij czerwony pin, aby precyzyjnie wskazać miejsce
            </span>
            <span className="mono" style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--pzn-blue)" }}>
              {lat || "—"}, {lon || "—"}
            </span>
          </div>
        </div>

        <aside className="v2Panel">
          <nav className="v2Tabs" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <button
              type="button"
              className={`v2Tab ${tab === "report" ? "v2TabActive" : ""}`}
              onClick={() => setTab("report")}
            >
              Nowe zgłoszenie
            </button>
            <button
              type="button"
              className={`v2Tab ${tab === "status" ? "v2TabActive" : ""}`}
              onClick={() => setTab("status")}
            >
              Moje zgłoszenie {receipt ? `(${receipt})` : ""}
            </button>
          </nav>

          <div className="v2Scroll" style={{ padding: 20 }}>
            {tab === "report" ? (
              <form
                style={{ display: "grid", gap: 16 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitApi("reports", {
                    category,
                    description,
                    latitude: Number(lat),
                    longitude: Number(lon),
                    ...(photo ? { photo } : {}),
                  });
                }}
              >
                {/* Smart City Category Tiles */}
                <div>
                  <div style={{ fontSize: "0.78rem", fontWeight: 700, marginBottom: 8 }}>
                    1. Wybierz kategorię
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    {CATEGORIES.map((c) => {
                      const active = category === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setCategory(c.id)}
                          style={{
                            textAlign: "left",
                            padding: "11px 12px",
                            borderRadius: 4,
                            border: active
                              ? "2px solid var(--pzn-blue)"
                              : "1px solid var(--pzn-border)",
                            background: active ? "var(--pzn-blue-soft)" : "#ffffff",
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            transition: "all 300ms var(--ease)",
                          }}
                        >
                          <c.icon
                            size={18}
                            color={active ? "var(--pzn-blue)" : "#4f6478"}
                          />
                          <div>
                            <div style={{ fontWeight: 700, fontSize: "0.83rem" }}>{c.name}</div>
                            <div style={{ fontSize: "0.71rem", color: "#5f7488" }}>{c.sub}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Coordinates synced with map */}
                <div>
                  <div style={{ fontSize: "0.78rem", fontWeight: 700, marginBottom: 6 }}>
                    2. Lokalizacja (zsynchronizowana z mapą)
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <label style={{ display: "grid", gap: 4, fontSize: "0.74rem", color: "#4f6478" }}>
                      Szerokość (lat)
                      <input
                        className="mono"
                        required
                        type="text"
                        inputMode="decimal"
                        value={lat}
                        onChange={(e) => handleCoordInput("lat", e.target.value)}
                      />
                    </label>
                    <label style={{ display: "grid", gap: 4, fontSize: "0.74rem", color: "#4f6478" }}>
                      Długość (lon)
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

                {/* Description */}
                <label style={{ display: "grid", gap: 6, fontSize: "0.78rem", fontWeight: 700 }}>
                  3. Opis miejsca (bez danych osobowych)
                  <textarea
                    rows={3}
                    required
                    minLength={8}
                    maxLength={500}
                    placeholder="np. Głęboka dziura przy wjeździe na drogę rowerową…"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>

                {/* Photo upload with EXIF/GPS privacy guarantee */}
                <div
                  style={{
                    border: "1px solid var(--pzn-border)",
                    borderRadius: 4,
                    padding: 12,
                    background: "var(--pzn-bg)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <span style={{ fontSize: "0.78rem", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <Camera size={14} /> 4. Zdjęcie (opcjonalnie)
                    </span>
                    <span style={{ fontSize: "0.72rem", color: "var(--pzn-green)", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <ShieldCheck size={13} /> EXIF/GPS usuwane lokalnie
                    </span>
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void onPhoto(e.target.files?.[0])}
                  />
                  {photoPreview && (
                    <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10 }}>
                      <img
                        src={photoPreview}
                        alt="Podgląd"
                        style={{ width: 110, height: 74, objectFit: "cover", borderRadius: 4, border: "1px solid var(--pzn-border)" }}
                      />
                      <div style={{ display: "grid", gap: 6 }}>
                        <span style={{ fontSize: "0.75rem", color: "var(--pzn-green)", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <CheckCircle2 size={13} /> Gotowe do wysyłki (bez GPS)
                        </span>
                        <button type="button" className="v2Btn v2BtnDanger" onClick={clearPhoto}>
                          <Trash2 size={12} /> Usuń zdjęcie
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  className="v2Btn v2BtnSolid"
                  style={{ height: 40, fontSize: "0.86rem" }}
                  disabled={busy}
                >
                  <Send size={14} /> {busy ? "Wysyłanie…" : "Wyślij zgłoszenie do Poznania"}
                </button>
              </form>
            ) : (
              <div style={{ display: "grid", gap: 14 }}>
                <div style={{ fontSize: "0.92rem", fontWeight: 700 }}>
                  Sprawdź status zgłoszenia
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    className="mono"
                    type="text"
                    style={{ flex: 1 }}
                    placeholder="Kod odbioru (np. POZ-8419)"
                    value={receipt}
                    onChange={(e) => {
                      setReceipt(e.target.value);
                      setStatus("");
                    }}
                  />
                  <button
                    type="button"
                    className="v2Btn v2BtnSolid"
                    disabled={busy || !receipt.trim()}
                    onClick={() => void submitApi("status", { receipt })}
                  >
                    <Search size={14} /> Sprawdź
                  </button>
                </div>

                {status && (
                  <div
                    style={{
                      border: "1px solid var(--pzn-blue)",
                      background: "var(--pzn-blue-soft)",
                      borderRadius: 4,
                      padding: 14,
                    }}
                  >
                    <div className="mono" style={{ fontSize: "0.74rem", color: "var(--pzn-blue)" }}>
                      KOD ODBIORU: {receipt}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: "0.9rem", marginTop: 4 }}>
                      {STATES[status] ?? status}
                    </div>
                    <div className="v2StepBar">
                      <div className="v2StepDot v2StepDotDone">1. Wysłano</div>
                      <div className="v2StepDot v2StepDotDone">2. Moderacja</div>
                      <div className={`v2StepDot ${status === "published" ? "v2StepDotDone" : ""}`}>
                        3. Na mapie
                      </div>
                      <div className="v2StepDot">4. Realizacja</div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
