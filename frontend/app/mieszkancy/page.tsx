"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
const categories: Record<string, string> = {
  surface: "Nawierzchnia",
  crossing: "Przejazd",
  obstacle: "Przeszkoda",
  other: "Inne",
};
const states: Record<string, string> = {
  received: "Przyjęte",
  published: "Zweryfikowane i dodane do warstwy zgłoszeń",
  dismissed: "Zamknięte bez publikacji",
};
export default function Portal() {
  const [info, setInfo] = useState<{
      case_count: number | null;
      threshold: number;
      available: boolean;
    } | null>(null),
    [error, setError] = useState(""),
    [receipt, setReceipt] = useState(""),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const [category, setCategory] = useState("surface"),
    [description, setDescription] = useState(""),
    [lat, setLat] = useState(""),
    [lon, setLon] = useState("");
  useEffect(() => {
    fetch("/api/v1/public/summary")
      .then((r) => {
        if (!r.ok) throw Error("Portal jest wyłączony.");
        return r.json();
      })
      .then(setInfo)
      .catch((e) => setError(e.message));
  }, []);
  async function act(path: string, body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/v1/citizen/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok)
        throw Error(
          path === "status"
            ? "Sprawdź kod zgłoszenia."
            : "Sprawdź opis i współrzędne w obszarze Poznania.",
        );
      const data = await r.json();
      if (data.receipt) {
        setReceipt(data.receipt);
        setDescription("");
      }
      setStatus(data.status);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Błąd połączenia.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="portal stack">
      <Link href="/">← Panel BRD</Link>
      <header>
        <span className="kicker">RADAR BRD · Poznań</span>
        <h1>Portal mieszkańca</h1>
        <span className="synthetic">Demonstracja · dane syntetyczne</span>
      </header>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {info && (
        <>
          <section className="panel">
            <h2>Przypadki SOR w próbce</h2>
            <p>
              {info.case_count === null
                ? "Liczebność ukryta. Próg publikacji wynosi " +
                  info.threshold +
                  " przypadków."
                : info.case_count +
                  " przypadków SOR w zbiorze demonstracyjnym."}
            </p>
          </section>
          {info.available && (
            <section className="panel">
              <h2>Zgłoś problem demonstracyjny</h2>
              <p>
                Podaj fikcyjny opis i miejsce w Poznaniu. Pomiń dane osób i
                informacje medyczne.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  act("reports", {
                    category,
                    description,
                    latitude: Number(lat),
                    longitude: Number(lon),
                  });
                }}
              >
                <label>
                  Kategoria
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    {Object.entries(categories).map(([v, n]) => (
                      <option key={v} value={v}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Opis
                  <textarea
                    value={description}
                    required
                    minLength={8}
                    maxLength={500}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
                <div className="formgrid">
                  <label>
                    Szerokość geograficzna
                    <input
                      required
                      type="number"
                      step="any"
                      min="52.25"
                      max="52.56"
                      value={lat}
                      onChange={(e) => setLat(e.target.value)}
                    />
                  </label>
                  <label>
                    Długość geograficzna
                    <input
                      required
                      type="number"
                      step="any"
                      min="16.65"
                      max="17.15"
                      value={lon}
                      onChange={(e) => setLon(e.target.value)}
                    />
                  </label>
                </div>
                <button className="primary" disabled={busy}>
                  Zapisz zgłoszenie
                </button>
              </form>
            </section>
          )}
          <section className="panel">
            <h2>Status zgłoszenia</h2>
            <label>
              Kod do sprawdzenia statusu
              <input
                value={receipt}
                onChange={(e) => {
                  setReceipt(e.target.value);
                  setStatus("");
                }}
              />
            </label>
            <button
              disabled={busy || !receipt}
              onClick={() => act("status", { receipt })}
            >
              Sprawdź status
            </button>
            {status && (
              <p role="status">{states[status]}. Zachowaj kod zgłoszenia.</p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
