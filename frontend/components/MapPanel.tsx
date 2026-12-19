"use client";
import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Geometry } from "geojson";
import { LocateFixed, MapPinned } from "lucide-react";
import type { Api } from "./api";

const city = { center: [16.925, 52.407] as [number, number], zoom: 12 };
const context = [
  { id: "cycling", label: "Trasy rowerowe", color: "#008677" },
  { id: "tram", label: "Torowiska tramwajowe", color: "#994d85" },
];
const layers = [
  { id: "cases", label: "Przypadki SOR", color: "#07544b" },
  { id: "infrastructure", label: "Infrastruktura zbioru", color: "#165d98" },
  { id: "reports", label: "Zgłoszenia", color: "#b85410" },
  { id: "works", label: "Remonty", color: "#675196" },
];
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };
function boundsFor(data: FeatureCollection[]) {
  const bounds = new maplibregl.LngLatBounds();
  function extend(g: Geometry) {
    if (g.type === "GeometryCollection") {
      g.geometries.forEach(extend);
      return;
    }
    function walk(v: unknown) {
      if (!Array.isArray(v)) return;
      if (typeof v[0] === "number" && typeof v[1] === "number")
        bounds.extend([v[0], v[1]]);
      else v.forEach(walk);
    }
    walk(g.coordinates);
  }
  data.forEach((d) => d.features.forEach((f) => extend(f.geometry)));
  return bounds;
}

export default function MapPanel({
  api,
  q,
  unknown,
  expanded = false,
}: {
  api: Api;
  q: string;
  unknown: number;
  expanded?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [selected, setSelected] = useState([
    "cycling",
    ...layers.map((l) => l.id),
  ]);
  const [data, setData] = useState<FeatureCollection[]>([]);
  const [err, setErr] = useState("");
  const [offline, setOffline] = useState(false);
  const [contextError, setContextError] = useState(false);
  const [noGL, setNoGL] = useState(false);

  useEffect(() => {
    if (!ref.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: ref.current,
        ...city,
        minZoom: 9,
        maxZoom: 19,
        attributionControl: {
          compact: false,
          customAttribution:
            '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>',
        },
        style: {
          version: 8,
          sources: {},
          layers: [
            {
              id: "background",
              type: "background",
              paint: { "background-color": "#edf2f2" },
            },
          ],
        },
      });
    } catch {
      setNoGL(true);
      return;
    }
    m.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right",
    );
    m.addControl(new maplibregl.FullscreenControl(), "top-right");
    m.addControl(new maplibregl.ScaleControl({ maxWidth: 90 }), "bottom-left");
    m.on("error", (event) => {
      if (!("sourceId" in event)) return;
      if (event.sourceId === "osm") setOffline(true);
      else if (context.some((l) => l.id === event.sourceId))
        setContextError(true);
    });
    m.on("sourcedata", (event) => {
      if (
        event.sourceId === "osm" &&
        event.sourceDataType === "content" &&
        event.tile?.state === "loaded"
      )
        setOffline(false);
    });
    m.on("load", () => {
      m.addSource("osm", {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        maxzoom: 19,
      });
      m.addLayer({
        id: "streets",
        type: "raster",
        source: "osm",
        paint: { "raster-saturation": -0.44, "raster-opacity": 0.89 },
      });
      for (const { id, color } of context) {
        m.addSource(id, { type: "geojson", data: "/api/v1/map/poznan/" + id });
        m.addLayer({
          id,
          type: "line",
          source: id,
          layout: {
            "line-join": "round",
            "line-cap": "round",
            visibility: id === "cycling" ? "visible" : "none",
          },
          paint: {
            "line-color": color,
            "line-opacity": 0.79,
            "line-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              9,
              0.65,
              12,
              2.1,
              16,
              5,
            ],
          },
        });
      }
      for (const { id, color, label } of layers) {
        m.addSource(id, { type: "geojson", data: empty });
        m.addLayer({
          id: id + "-line",
          type: "line",
          source: id,
          filter: ["==", "$type", "LineString"],
          paint: { "line-color": color, "line-width": 5 },
        });
        m.addLayer({
          id: id + "-point",
          type: "circle",
          source: id,
          filter: ["==", "$type", "Point"],
          paint: {
            "circle-color": color,
            "circle-radius": 8,
            "circle-stroke-color": "#fff",
            "circle-stroke-width": 3,
          },
        });
        m.on("click", id + "-point", (e) => {
          const props = e.features?.[0]?.properties;
          if (props)
            new maplibregl.Popup()
              .setLngLat(e.lngLat)
              .setText(
                [label, props.label, props.count, props.source]
                  .filter(Boolean)
                  .join(" · "),
              )
              .addTo(m);
        });
      }
      setMap(m);
    });
    return () => {
      m.remove();
    };
  }, []);

  useEffect(() => {
    let active = true;
    setErr("");
    setData([]);
    Promise.all(
      layers.map((l) =>
        api<FeatureCollection>("/map/features" + q + "&layer=" + l.id),
      ),
    )
      .then((result) => {
        if (active) setData(result);
      })
      .catch((e) => {
        if (active) setErr(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, q]);

  useEffect(() => {
    if (!map) return;
    layers.forEach(({ id }, index) =>
      map
        .getSource<maplibregl.GeoJSONSource>(id)
        ?.setData(data[index] ?? empty),
    );
    if (!data.length) return;
    const bounds = boundsFor(data);
    if (bounds.isEmpty()) map.jumpTo(city);
    else map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 });
  }, [map, data]);

  useEffect(() => {
    if (!map) return;
    for (const { id } of [...context, ...layers]) {
      const visibility = selected.includes(id) ? "visible" : "none";
      for (const key of [id, id + "-line", id + "-point"]) {
        if (map.getLayer(key))
          map.setLayoutProperty(key, "visibility", visibility);
      }
    }
  }, [map, selected]);

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  }
  const available = layers.filter((_, i) => data[i]?.features.length);
  return (
    <section className="panel mapPanel">
      <div className="split">
        <div className="sectionTitle">
          <MapPinned />
          <h2>Mapa Poznania</h2>
        </div>
        {map && (
          <button onClick={() => map.easeTo({ ...city, duration: 350 })}>
            <LocateFixed size={16} />
            Pokaż Poznań
          </button>
        )}
      </div>
      <div className="mapLegend">
        {[...context, ...available].map(({ id, label, color }) => {
          const index = layers.findIndex((l) => l.id === id);
          return (
            <button
              key={id}
              aria-pressed={selected.includes(id)}
              onClick={() => toggle(id)}
              disabled={noGL}
            >
              <i
                className={index < 0 ? "lineSwatch" : "pointSwatch"}
                style={{ background: color }}
              />
              {label}
              {index >= 0 ? " (" + data[index].features.length + ")" : ""}
            </button>
          );
        })}
      </div>
      {err && <p role="alert">{err}</p>}
      {offline && (
        <p role="status">
          Nie udało się pobrać części podkładu ulic. Warstwy miejskie są
          dostępne lokalnie.
        </p>
      )}
      {contextError && (
        <p role="alert">Nie udało się pobrać części warstw miejskich.</p>
      )}
      {noGL ? (
        <iframe
          className="map"
          title="Poznań w OpenStreetMap"
          src="https://www.openstreetmap.org/export/embed.html?bbox=16.83,52.37,17.02,52.45&layer=mapnik"
        />
      ) : (
        <div
          className={expanded ? "map mapExpanded" : "map"}
          ref={ref}
          aria-label="Mapa warstw przestrzennych"
        ></div>
      )}
      <div className="mapCredits">
        <span>Warstwy miejskie · 19.12.2026</span>
      </div>
      {noGL && (
        <p>
          Przełączanie warstw wymaga WebGL. Dane zbioru są dostępne w wykazie.
        </p>
      )}
      {unknown > 0 && (
        <p>{unknown} przypadków bez potwierdzonego miejsca zdarzenia.</p>
      )}
      {available.length > 0 && (
        <details>
          <summary>Wykaz obiektów i źródeł</summary>
          {layers.map(
            ({ id, label }, i) =>
              data[i]?.features.length > 0 && (
                <div key={id}>
                  <strong>{label}</strong>
                  {data[i].features.map((f, j) => (
                    <p key={j}>
                      {f.properties?.label} · {f.properties?.source}
                    </p>
                  ))}
                </div>
              ),
          )}
        </details>
      )}
    </section>
  );
}
