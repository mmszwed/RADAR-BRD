"use client";
import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Geometry, GeoJsonProperties } from "geojson";
import { LocateFixed, MapPinned } from "lucide-react";
import type { Api } from "./api";
import MapCheck, { type CheckResult, type CheckState } from "./MapCheck";

const city = { center: [16.925, 52.407] as [number, number], zoom: 12 };
const layers = [
  { id: "cases", label: "Przypadki SOR", color: "#07544b" },
  { id: "infrastructure", label: "Infrastruktura zbioru", color: "#165d98" },
  { id: "reports", label: "Zgłoszenia", color: "#b85410" },
  { id: "works", label: "Remonty", color: "#675196" },
];
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };

// Warstwy miejskie z /city/map/layer/{layer}
const defaultCity = ["districts", "cycleway", "tram", "clusters", "counters"];
const denseLayers = ["crossing", "signal", "calming", "tram_crossing"];
const denseMinZoom = 13;
const lineStyles: Record<string, { color: string; width: number }> = {
  districts: { color: "#8c9494", width: 1 },
  cycleway: { color: "#1a9641", width: 2.5 },
  tram: { color: "#3d434a", width: 2.5 },
};
const pointStyles: Record<
  string,
  { color: string; radius: number; stroke: string; strokeWidth: number }
> = {
  crossing: {
    color: "#ffffff",
    radius: 4.5,
    stroke: "#222222",
    strokeWidth: 1.5,
  },
  signal: { color: "#d7191c", radius: 4.5, stroke: "#ffffff", strokeWidth: 1 },
  calming: { color: "#f28c28", radius: 4.5, stroke: "#ffffff", strokeWidth: 1 },
  tram_crossing: {
    color: "#7b3294",
    radius: 4.5,
    stroke: "#ffffff",
    strokeWidth: 1,
  },
  counters: { color: "#1f6fd1", radius: 7, stroke: "#ffffff", strokeWidth: 2 },
};
const cityNames = [
  ...Object.keys(lineStyles),
  ...Object.keys(pointStyles),
  "clusters",
];
const clusterPalette = [
  "#c0392b",
  "#2980b9",
  "#8e44ad",
  "#16a085",
  "#d35400",
  "#2c3e50",
  "#7f8c8d",
  "#27ae60",
];
const clusterColors = new Map<string, string>();
function clusterColor(code: string) {
  let color = clusterColors.get(code);
  if (!color) {
    color = clusterPalette[clusterColors.size % clusterPalette.length];
    clusterColors.set(code, color);
  }
  return color;
}
function withColors(fc: FeatureCollection): FeatureCollection {
  return {
    ...fc,
    features: fc.features.map((f) => ({
      ...f,
      properties: {
        ...f.properties,
        color: clusterColor(String(f.properties?.problem_code ?? "")),
      },
    })),
  };
}
function cityId(name: string) {
  return "city-" + name;
}
function cityText(name: string, p: GeoJsonProperties): string {
  if (!p) return "";
  if (name === "clusters")
    return [p.problem_label, p.address, p.report_count + " zgłoszeń"]
      .filter(Boolean)
      .join(" · ");
  if (name === "counters")
    return [
      p.name,
      p.daily_avg != null ? "średnio " + p.daily_avg + " rowerów/dzień" : "",
    ]
      .filter(Boolean)
      .join(" · ");
  return [p.name, p.kind].filter(Boolean).join(" · ");
}
type CityLayer = {
  layer: string;
  label: string;
  count: number;
  geometry: "line" | "point" | "polygon";
  source: string;
};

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
  const apiRef = useRef(api);
  const checkSeq = useRef(0);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [selected, setSelected] = useState(layers.map((l) => l.id));
  const [cityOn, setCityOn] = useState<string[]>(defaultCity);
  const [cityMeta, setCityMeta] = useState<CityLayer[]>([]);
  const [cityMetaError, setCityMetaError] = useState(false);
  const [cityFailed, setCityFailed] = useState<string[]>([]);
  const [zoomOut, setZoomOut] = useState(false);
  const [check, setCheck] = useState<CheckState | null>(null);
  const [data, setData] = useState<FeatureCollection[]>([]);
  const [err, setErr] = useState("");
  const [offline, setOffline] = useState(false);
  const [noGL, setNoGL] = useState(false);

  useEffect(() => {
    apiRef.current = api;
  }, [api]);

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
    });
    m.on("sourcedata", (event) => {
      if (
        event.sourceId === "osm" &&
        event.sourceDataType === "content" &&
        event.tile?.state === "loaded"
      )
        setOffline(false);
    });

    // Otwiera panel wyniku sprawdzenia; seq chroni przed starymi odpowiedziami.
    const inspect = (
      lng: number,
      lat: number,
      problem: string,
      title: string,
    ) => {
      const seq = ++checkSeq.current;
      setCheck({ title, loading: true, error: "", result: null });
      apiRef
        .current<CheckResult>(
          `/city/map/check?lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}&problem=${encodeURIComponent(problem)}`,
        )
        .then((result) => {
          if (seq === checkSeq.current)
            setCheck({ title, loading: false, error: "", result });
        })
        .catch((e: Error) => {
          if (seq === checkSeq.current)
            setCheck({
              title,
              loading: false,
              error: "Nie udało się sprawdzić: " + e.message,
              result: null,
            });
        });
    };
    const popup = (lngLat: maplibregl.LngLatLike, text: string) => {
      if (text) new maplibregl.Popup().setLngLat(lngLat).setText(text).addTo(m);
    };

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

      for (const [name, s] of Object.entries(lineStyles)) {
        m.addSource(cityId(name), { type: "geojson", data: empty });
        m.addLayer({
          id: cityId(name),
          type: "line",
          source: cityId(name),
          layout: {
            "line-join": "round",
            "line-cap": "round",
            visibility: "none",
          },
          paint: {
            "line-color": s.color,
            "line-width": s.width,
            "line-opacity": 0.85,
          },
        });
      }
      for (const [name, s] of Object.entries(pointStyles)) {
        m.addSource(cityId(name), { type: "geojson", data: empty });
        m.addLayer({
          id: cityId(name),
          type: "circle",
          source: cityId(name),
          layout: { visibility: "none" },
          paint: {
            "circle-color": s.color,
            "circle-radius": s.radius,
            "circle-stroke-color": s.stroke,
            "circle-stroke-width": s.strokeWidth,
          },
        });
      }
      m.addSource(cityId("clusters"), { type: "geojson", data: empty });
      m.addLayer({
        id: cityId("clusters"),
        type: "circle",
        source: cityId("clusters"),
        layout: { visibility: "none" },
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            11,
            ["interpolate", ["linear"], ["get", "report_count"], 10, 3, 200, 9],
            16,
            [
              "interpolate",
              ["linear"],
              ["get", "report_count"],
              10,
              10,
              200,
              26,
            ],
          ],
          "circle-opacity": 0.75,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1,
        },
      });

      for (const name of cityNames) {
        m.on("click", cityId(name), (e) => {
          const p = e.features?.[0]?.properties;
          if (!p) return;
          popup(e.lngLat, cityText(name, p));
          if (name === "clusters")
            inspect(
              e.lngLat.lng,
              e.lngLat.lat,
              String(p.problem_code ?? ""),
              String(p.problem_label ?? "Skupisko zgłoszeń"),
            );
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
            popup(
              e.lngLat,
              [label, props.label, props.count, props.source]
                .filter(Boolean)
                .join(" · "),
            );
          if (id === "cases")
            inspect(e.lngLat.lng, e.lngLat.lat, "SOR", "Przypadek SOR");
        });
      }
      setMap(m);
    });
    return () => {
      m.remove();
    };
  }, []);

  // Katalog warstw miejskich (nazwy, liczby, etykiety).
  useEffect(() => {
    let active = true;
    api<{ items: CityLayer[] }>("/city/map/layers")
      .then((r) => {
        if (active) setCityMeta(r.items);
      })
      .catch(() => {
        if (active) setCityMetaError(true);
      });
    return () => {
      active = false;
    };
  }, [api]);

  // Ładowanie włączonych warstw miejskich; gęste warstwy punktowe odświeżane po przesunięciu mapy.
  useEffect(() => {
    if (!map) return;
    let active = true;
    const load = (name: string) => {
      const src = map.getSource<maplibregl.GeoJSONSource>(cityId(name));
      if (!src) return;
      const dense = denseLayers.includes(name);
      if (dense && map.getZoom() < denseMinZoom) {
        src.setData(empty);
        return;
      }
      const b = map.getBounds();
      const query = dense
        ? "?bbox=" +
          [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(",")
        : "";
      apiRef
        .current<FeatureCollection>("/city/map/layer/" + name + query)
        .then((fc) => {
          if (!active) return;
          src.setData(name === "clusters" ? withColors(fc) : fc);
          setCityFailed((f) => f.filter((x) => x !== name));
        })
        .catch(() => {
          if (!active) return;
          src.setData(empty);
          setCityFailed((f) => (f.includes(name) ? f : [...f, name]));
        });
    };
    const onMove = () => {
      setZoomOut(map.getZoom() < denseMinZoom);
      for (const name of cityOn) if (denseLayers.includes(name)) load(name);
    };
    onMove();
    for (const name of cityOn) if (!denseLayers.includes(name)) load(name);
    map.on("moveend", onMove);
    return () => {
      active = false;
      map.off("moveend", onMove);
    };
  }, [map, cityOn]);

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
    for (const { id } of layers) {
      const visibility = selected.includes(id) ? "visible" : "none";
      for (const key of [id, id + "-line", id + "-point"]) {
        if (map.getLayer(key))
          map.setLayoutProperty(key, "visibility", visibility);
      }
    }
    for (const name of cityNames) {
      const visibility = cityOn.includes(name) ? "visible" : "none";
      if (map.getLayer(cityId(name)))
        map.setLayoutProperty(cityId(name), "visibility", visibility);
    }
  }, [map, selected, cityOn]);

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  }
  function toggleCity(name: string) {
    setCityOn((current) =>
      current.includes(name)
        ? current.filter((x) => x !== name)
        : [...current, name],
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
        {cityMeta.map(({ layer, label, count }) => (
          <label key={layer} style={{ display: "inline-flex", gap: 6 }}>
            <input
              type="checkbox"
              checked={cityOn.includes(layer)}
              onChange={() => toggleCity(layer)}
              disabled={noGL}
            />
            {label} ({count})
            {zoomOut &&
              denseLayers.includes(layer) &&
              cityOn.includes(layer) &&
              " — przybliż, aby zobaczyć"}
          </label>
        ))}
        {available.map(({ id, label, color }) => (
          <button
            key={id}
            aria-pressed={selected.includes(id)}
            onClick={() => toggle(id)}
            disabled={noGL}
          >
            <i className="pointSwatch" style={{ background: color }} />
            {label} (
            {data[layers.findIndex((l) => l.id === id)].features.length})
          </button>
        ))}
      </div>
      <div className="mapCredits">
        <span>
          Warstwy: OpenStreetMap (ODbL), osiedla i liczniki: Miasto Poznań
        </span>
      </div>
      {err && <p role="alert">{err}</p>}
      {offline && (
        <p role="status">
          Nie udało się pobrać części podkładu ulic. Warstwy miejskie są
          dostępne lokalnie.
        </p>
      )}
      {cityMetaError && (
        <p role="alert">Nie udało się pobrać listy warstw miejskich.</p>
      )}
      {cityFailed.length > 0 && (
        <p role="alert">
          Nie udało się pobrać warstw:{" "}
          {cityFailed
            .map((n) => cityMeta.find((c) => c.layer === n)?.label ?? n)
            .join(", ")}
          . Pozostałe warstwy działają.
        </p>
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
      {check && <MapCheck check={check} onClose={() => setCheck(null)} />}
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
