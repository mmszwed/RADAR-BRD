"use client";
import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Geometry } from "geojson";
import { Api } from "./api";
const layers = {
  cases: "Przypadki SOR",
  infrastructure: "Infrastruktura",
  reports: "Zgłoszenia",
  works: "Remonty",
};
const colors = ["#006755", "#165d98", "#a54e12", "#675196"];
export default function MapPanel({
  api,
  q,
  unknown,
}: {
  api: Api;
  q: string;
  unknown: number;
}) {
  const ref = useRef<HTMLDivElement>(null),
    [selected, setSelected] = useState<string[]>(Object.keys(layers)),
    [err, setErr] = useState(""),
    [data, setData] = useState<FeatureCollection[]>([]),
    [noGL, setNoGL] = useState(false);
  useEffect(() => {
    let active = true;
    setErr("");
    setData([]);
    Promise.all(
      Object.keys(layers).map((k) =>
        api<FeatureCollection>("/map/features" + q + "&layer=" + k),
      ),
    )
      .then((r) => active && setData(r))
      .catch((e) => active && setErr(e.message));
    return () => {
      active = false;
    };
  }, [api, q]);
  useEffect(() => {
    if (!ref.current || !data.length) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: ref.current,
        center: [16.924, 52.409],
        zoom: 13,
        style: {
          version: 8,
          sources: {},
          layers: [
            {
              id: "background",
              type: "background",
              paint: { "background-color": "#eef3ef" },
            },
          ],
        },
        attributionControl: false,
      });
    } catch {
      setNoGL(true);
      return;
    }
    m.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right",
    );
    m.on("load", () => {
      const bounds = new maplibregl.LngLatBounds();
      function extend(g: Geometry) {
        if (g.type === "GeometryCollection") {
          g.geometries.forEach(extend);
          return;
        }
        function walk(v: unknown) {
          if (Array.isArray(v)) {
            if (typeof v[0] === "number" && typeof v[1] === "number")
              bounds.extend([v[0], v[1]]);
            else v.forEach(walk);
          }
        }
        walk(g.coordinates);
      }
      Object.keys(layers).forEach((k, i) => {
        if (!selected.includes(k)) return;
        m.addSource(k, { type: "geojson", data: data[i] });
        m.addLayer({
          id: k + "-line",
          type: "line",
          source: k,
          filter: ["==", "$type", "LineString"],
          paint: { "line-color": colors[i], "line-width": 5 },
        });
        m.addLayer({
          id: k + "-point",
          type: "circle",
          source: k,
          filter: ["==", "$type", "Point"],
          paint: {
            "circle-color": colors[i],
            "circle-radius": 8,
            "circle-stroke-color": "#fff",
            "circle-stroke-width": 3,
          },
        });
        data[i].features.forEach((f) => extend(f.geometry));
      });
      if (!bounds.isEmpty())
        m.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 });
    });
    return () => m.remove();
  }, [data, selected]);
  return (
    <section className="panel">
      <div className="sectionTitle">
        <h2>Mapa warstw</h2>
      </div>
      <p>{unknown} przypadków bez potwierdzonego miejsca zdarzenia.</p>
      <div className="legend">
        {Object.entries(layers).map(([k, v], i) => (
          <label className="check" key={k}>
            <input
              type="checkbox"
              checked={selected.includes(k)}
              onChange={() =>
                setSelected(
                  selected.includes(k)
                    ? selected.filter((x) => x !== k)
                    : [...selected, k],
                )
              }
            />
            <i style={{ background: colors[i] }} />
            {v} ({data[i]?.features.length ?? 0})
          </label>
        ))}
      </div>
      {err && <p role="alert">{err}</p>}
      {noGL ? (
        <p>
          Przeglądarka nie udostępnia WebGL. Obiekty są dostępne w wykazie
          warstw.
        </p>
      ) : (
        <div
          className="map"
          ref={ref}
          aria-label="Mapa warstw przestrzennych"
        />
      )}
      <details>
        <summary>Wykaz obiektów i źródeł</summary>
        {data.map(
          (d, i) =>
            selected.includes(Object.keys(layers)[i]) && (
              <div key={i}>
                <strong>{Object.values(layers)[i]}</strong>
                {d.features.length ? (
                  d.features.map((f, j) => (
                    <p key={j}>
                      {f.properties?.label} · {f.properties?.source}
                    </p>
                  ))
                ) : (
                  <p>Brak obiektów w zakresie.</p>
                )}
              </div>
            ),
        )}
      </details>
    </section>
  );
}
