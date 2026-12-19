"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Geometry, GeoJsonProperties } from "geojson";
import {
  ArrowRight,
  Flame,
  Layers,
  LocateFixed,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import type { Api } from "./api";
import MapCheck, { type CheckResult, type CheckState } from "./MapCheck";

const city = { center: [16.925, 52.407] as [number, number], zoom: 12.6 };

const layers = [
  { id: "cases", label: "Przypadki SOR", color: "#5e35d1" },
  { id: "infrastructure", label: "Infrastruktura zbioru", color: "#174787" },
  { id: "reports", label: "Zgłoszenia z portalu", color: "#c2740a" },
  { id: "works", label: "Remonty", color: "#675196" },
];
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };

const defaultCity = ["districts", "clusters"];
const denseLayers = ["crossing", "signal", "calming", "tram_crossing"];
const denseMinZoom = 13;

const lineStyles: Record<string, { color: string; width: number }> = {
  districts: { color: "#8c939e", width: 1 },
  cycleway: { color: "#0f7650", width: 2.8 },
  tram: { color: "#2d3440", width: 2.4 },
};

const pointStyles: Record<
  string,
  { color: string; radius: number; stroke: string; strokeWidth: number }
> = {
  crossing: { color: "#ffffff", radius: 4.5, stroke: "#11151c", strokeWidth: 1.6 },
  signal: { color: "#c8342a", radius: 5, stroke: "#ffffff", strokeWidth: 1.4 },
  calming: { color: "#c2740a", radius: 4.5, stroke: "#ffffff", strokeWidth: 1.2 },
  tram_crossing: { color: "#7b3294", radius: 5, stroke: "#ffffff", strokeWidth: 1.2 },
  counters: { color: "#174787", radius: 7, stroke: "#ffffff", strokeWidth: 2.2 },
};

const cityNames = [
  ...Object.keys(lineStyles),
  ...Object.keys(pointStyles),
  "clusters",
];

const QUICK_SPOTS = [
  { name: "Most Teatralny", lat: 52.4098, lon: 16.9129, problem: "tram_tracks" },
  { name: "Święty Marcin 33", lat: 52.4077, lon: 16.9234, problem: "vehicle_on_sidewalk" },
  { name: "Rondo Kaponiera", lat: 52.4075, lon: 16.91214, problem: "signal_fault" },
  { name: "Szamarzewskiego 42", lat: 52.41138, lon: 16.89609, problem: "surface_defect" },
];

const MIN_DATE = "2020-01-01";
const MAX_DATE = "2026-12-31";

function dateToMs(iso: string): number {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : Date.parse(MIN_DATE);
}

function msToIso(ms: number): string {
  const d = new Date(ms);
  return d.toISOString().slice(0, 10);
}

function makeCircleGeoJson(lon: number, lat: number, radiusM = 100): FeatureCollection {
  const pts = 48;
  const coords: [number, number][] = [];
  const km = radiusM / 1000;
  const distX = km / (111.32 * Math.cos((lat * Math.PI) / 180));
  const distY = km / 110.574;
  for (let i = 0; i <= pts; i++) {
    const theta = (i / pts) * 2 * Math.PI;
    coords.push([lon + distX * Math.cos(theta), lat + distY * Math.sin(theta)]);
  }
  return {
    type: "FeatureCollection",
    features: [
      { type: "Feature", geometry: { type: "Polygon", coordinates: [coords] }, properties: {} },
      { type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: {} },
    ],
  };
}

function cityId(name: string) {
  return "city-" + name;
}

function withClusterColors(fc: FeatureCollection): FeatureCollection {
  const palette: Record<string, string> = {
    vehicle_on_sidewalk: "#c8342a",
    tram_tracks: "#5e35d1",
    surface_defect: "#c2740a",
    signal_fault: "#174787",
    obstacle: "#0f7650",
  };
  return {
    ...fc,
    features: fc.features.map((f) => ({
      ...f,
      properties: {
        ...f.properties,
        color: palette[String(f.properties?.problem_code ?? "")] ?? "#c2740a",
      },
    })),
  };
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
  initialFocus,
  onGoToInbox,
}: {
  api: Api;
  q: string;
  unknown?: number;
  initialFocus?: { lat: number; lon: number; label: string; problem?: string } | null;
  onGoToInbox?: (addressHint?: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const apiRef = useRef(api);
  const checkSeq = useRef(0);

  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"heatmap" | "points">("heatmap");
  const [selected, setSelected] = useState<string[]>([]);
  const [cityOn, setCityOn] = useState<string[]>(defaultCity);
  const [cityMeta, setCityMeta] = useState<CityLayer[]>([]);
  const [zoomOut, setZoomOut] = useState(false);
  const [check, setCheck] = useState<CheckState | null>(null);
  const [data, setData] = useState<FeatureCollection[]>([]);
  const [rawClusters, setRawClusters] = useState<FeatureCollection>(empty);
  const [noGL, setNoGL] = useState(false);

  // Date range Od -> Do + Timelapse playback
  const [dateFrom, setDateFrom] = useState(MIN_DATE);
  const [dateTo, setDateTo] = useState(MAX_DATE);
  const [cursorPct, setCursorPct] = useState(100);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    apiRef.current = api;
  }, [api]);

  const fromMs = dateToMs(dateFrom);
  const toMs = Math.max(fromMs, dateToMs(dateTo));
  const activeEndMs = fromMs + ((toMs - fromMs) * cursorPct) / 100;
  const activeEndIso = msToIso(activeEndMs);

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    const durationMs = 11000; // smooth 11s full timeline sweep

    const tick = (now: number) => {
      const dt = Math.min(80, now - lastTs);
      lastTs = now;
      setCursorPct((prev) => {
        const next = prev + (dt / durationMs) * 100;
        return next >= 100 ? 0 : next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing]);

  const filteredClusters = useMemo<FeatureCollection>(() => {
    const rampMs = Math.max(1000 * 60 * 60 * 24 * 90, (toMs - fromMs) * 0.08);
    const feats = [];
    for (const f of rawClusters.features) {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const fStart = dateToMs(String(p.first_at ?? `${p.first_year ?? 2020}-01-01`));
      const fEnd = dateToMs(String(p.last_at ?? MAX_DATE));
      if (fStart > activeEndMs || fEnd < fromMs) continue;
      // Smooth continuous bloom from 0 -> 1 as activeEndMs sweeps past fStart
      const progress = cursorPct >= 99.8 ? 1 : Math.min(1, Math.max(0.05, (activeEndMs - fStart) / rampMs));
      const baseReports = Number(p.report_count ?? 12);
      feats.push({
        ...f,
        properties: {
          ...p,
          anim_weight: baseReports * progress,
        },
      });
    }
    return { type: "FeatureCollection", features: feats };
  }, [rawClusters, fromMs, toMs, activeEndMs, cursorPct]);

  const filteredCases = useMemo<FeatureCollection>(() => {
    const base = data[0] ?? empty;
    const feats = base.features.filter((f) => {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const t = dateToMs(`${p.first_year ?? 2021}-06-01`);
      return t >= fromMs && t <= activeEndMs;
    });
    return { type: "FeatureCollection", features: feats };
  }, [data, fromMs, activeEndMs]);

  const runInspect = (
    m: maplibregl.Map | null,
    lng: number,
    lat: number,
    problem: string,
    title: string,
    fly = false,
  ) => {
    const seq = ++checkSeq.current;
    if (m) {
      m.getSource<maplibregl.GeoJSONSource>("inspect-ring")?.setData(
        makeCircleGeoJson(lng, lat, 100),
      );
      if (fly) m.flyTo({ center: [lng, lat], zoom: 15.6, duration: 600 });
    }
    setCheck({ title, coords: { lat, lon: lng }, loading: true, error: "", result: null });
    apiRef
      .current<CheckResult>(
        `/city/map/check?lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}&problem=${encodeURIComponent(problem)}`,
      )
      .then((result) => {
        if (seq === checkSeq.current)
          setCheck({ title, coords: { lat, lon: lng }, loading: false, error: "", result });
      })
      .catch((e: Error) => {
        if (seq === checkSeq.current)
          setCheck({
            title,
            coords: { lat, lon: lng },
            loading: false,
            error: "Nie udało się sprawdzić: " + e.message,
            result: null,
          });
      });
  };

  useEffect(() => {
    if (!ref.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: ref.current,
        ...city,
        minZoom: 10,
        maxZoom: 19,
        attributionControl: {
          compact: true,
          customAttribution: "© OpenStreetMap contributors",
        },
        style: {
          version: 8,
          sources: {},
          layers: [
            { id: "background", type: "background", paint: { "background-color": "#efede7" } },
          ],
        },
      });
    } catch {
      setNoGL(true);
      return;
    }

    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    m.addControl(new maplibregl.ScaleControl({ maxWidth: 100 }), "bottom-left");

    const popup = (lngLat: maplibregl.LngLatLike, text: string) => {
      if (text) new maplibregl.Popup({ offset: 12 }).setLngLat(lngLat).setText(text).addTo(m);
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
        paint: { "raster-saturation": -0.45, "raster-opacity": 0.9 },
      });

      for (const [name, s] of Object.entries(lineStyles)) {
        m.addSource(cityId(name), { type: "geojson", data: empty });
        m.addLayer({
          id: cityId(name),
          type: "line",
          source: cityId(name),
          layout: { "line-join": "round", "line-cap": "round", visibility: "none" },
          paint: { "line-color": s.color, "line-width": s.width, "line-opacity": 0.78 },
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

      // Clusters source: drives BOTH WebGL Heatmap AND clickable Circles
      m.addSource(cityId("clusters"), { type: "geojson", data: empty });

      m.addLayer({
        id: "city-clusters-heat",
        type: "heatmap",
        source: cityId("clusters"),
        paint: {
          "heatmap-weight": [
            "interpolate",
            ["linear"],
            ["coalesce", ["get", "anim_weight"], ["get", "report_count"], 10],
            0,
            0,
            10,
            0.25,
            80,
            0.75,
            210,
            1.4,
          ],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 10, 0.9, 15, 2.2],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 10, 18, 13, 30, 16, 42],
          "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0.85, 16, 0.45],
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0,
            "rgba(255, 255, 255, 0)",
            0.18,
            "rgba(254, 217, 118, 0.55)",
            0.42,
            "rgba(253, 141, 60, 0.78)",
            0.7,
            "rgba(227, 26, 28, 0.88)",
            1,
            "rgba(128, 0, 38, 0.96)",
          ],
        },
      });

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
            ["interpolate", ["linear"], ["get", "report_count"], 10, 4, 200, 10],
            16,
            ["interpolate", ["linear"], ["get", "report_count"], 10, 9, 200, 22],
          ],
          "circle-opacity": 0.85,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.6,
        },
      });

      m.addSource("inspect-ring", { type: "geojson", data: empty });
      m.addLayer({
        id: "inspect-ring-fill",
        type: "fill",
        source: "inspect-ring",
        filter: ["==", "$type", "Polygon"],
        paint: { "fill-color": "#11151c", "fill-opacity": 0.1 },
      });
      m.addLayer({
        id: "inspect-ring-line",
        type: "line",
        source: "inspect-ring",
        filter: ["==", "$type", "Polygon"],
        paint: { "line-color": "#11151c", "line-width": 1.8, "line-dasharray": [3, 2] },
      });

      for (const name of cityNames) {
        m.on("mouseenter", cityId(name), () => {
          m.getCanvas().style.cursor = "pointer";
        });
        m.on("mouseleave", cityId(name), () => {
          m.getCanvas().style.cursor = "";
        });
        m.on("click", cityId(name), (e) => {
          const p = e.features?.[0]?.properties;
          if (!p) return;
          popup(e.lngLat, cityText(name, p));
          if (name === "clusters") {
            runInspect(
              m,
              e.lngLat.lng,
              e.lngLat.lat,
              String(p.problem_code ?? ""),
              String(p.address ?? p.problem_label ?? "Skupisko"),
            );
          }
        });
      }

      for (const { id, color, label } of layers) {
        m.addSource(id, { type: "geojson", data: empty });
        m.addLayer({
          id: id + "-line",
          type: "line",
          source: id,
          filter: ["==", "$type", "LineString"],
          paint: { "line-color": color, "line-width": 4 },
        });
        m.addLayer({
          id: id + "-point",
          type: "circle",
          source: id,
          filter: ["==", "$type", "Point"],
          paint: {
            "circle-color": color,
            "circle-radius": 8,
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2.5,
          },
        });
        m.on("mouseenter", id + "-point", () => {
          m.getCanvas().style.cursor = "pointer";
        });
        m.on("mouseleave", id + "-point", () => {
          m.getCanvas().style.cursor = "";
        });
        m.on("click", id + "-point", (e) => {
          const props = e.features?.[0]?.properties;
          if (props) popup(e.lngLat, [label, props.label].filter(Boolean).join(" · "));
          if (id === "cases") {
            runInspect(
              m,
              e.lngLat.lng,
              e.lngLat.lat,
              "SOR",
              String(props?.label ?? "Przypadek SOR"),
            );
          }
        });
      }

      // Clicking anywhere in heatmap mode checks nearest OSM infrastructure too!
      m.on("click", (e) => {
        const hits = m.queryRenderedFeatures(e.point, {
          layers: ["cases-point", cityId("clusters"), cityId("counters")].filter((id) =>
            Boolean(m.getLayer(id)),
          ),
        });
        if (hits.length > 0) return;
        runInspect(
          m,
          e.lngLat.lng,
          e.lngLat.lat,
          "surface_defect",
          `Punkt (${e.lngLat.lat.toFixed(4)}, ${e.lngLat.lng.toFixed(4)})`,
        );
      });

      setMap(m);
    });

    return () => {
      m.remove();
    };
  }, []);

  useEffect(() => {
    if (!map || !initialFocus) return;
    runInspect(
      map,
      initialFocus.lon,
      initialFocus.lat,
      initialFocus.problem ?? "tram_tracks",
      initialFocus.label,
      true,
    );
  }, [map, initialFocus]);

  useEffect(() => {
    let active = true;
    api<{ items: CityLayer[] }>("/city/map/layers")
      .then((r) => active && setCityMeta(r.items))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api]);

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
        ? "?bbox=" + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(",")
        : "";
      apiRef
        .current<FeatureCollection>("/city/map/layer/" + name + query)
        .then((fc) => {
          if (!active) return;
          if (name === "clusters") setRawClusters(withClusterColors(fc));
          else src.setData(fc);
        })
        .catch(() => active && src.setData(empty));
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
    if (!map) return;
    map.getSource<maplibregl.GeoJSONSource>(cityId("clusters"))?.setData(filteredClusters);
  }, [map, filteredClusters]);

  useEffect(() => {
    let active = true;
    Promise.all(
      layers.map((l) => api<FeatureCollection>("/map/features" + q + "&layer=" + l.id)),
    )
      .then((result) => active && setData(result))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, q]);

  useEffect(() => {
    if (!map) return;
    map.getSource<maplibregl.GeoJSONSource>("cases")?.setData(filteredCases);
    layers.slice(1).forEach(({ id }, i) =>
      map.getSource<maplibregl.GeoJSONSource>(id)?.setData(data[i + 1] ?? empty),
    );
  }, [map, data, filteredCases]);

  useEffect(() => {
    if (!map || initialFocus || !data.length) return;
    const b = boundsFor(data);
    if (!b.isEmpty()) map.fitBounds(b, { padding: 70, maxZoom: 13.5, duration: 0 });
  }, [map, data, initialFocus]);

  // Toggle visibility: Heatmap vs Points cleanly!
  useEffect(() => {
    if (!map) return;
    const inHeat = viewMode === "heatmap";
    for (const { id } of layers) {
      const vis = !inHeat && selected.includes(id) ? "visible" : "none";
      for (const key of [id + "-line", id + "-point"]) {
        if (map.getLayer(key)) map.setLayoutProperty(key, "visibility", vis);
      }
    }
    const clustersEnabled = cityOn.includes("clusters");
    if (map.getLayer("city-clusters-heat")) {
      map.setLayoutProperty(
        "city-clusters-heat",
        "visibility",
        clustersEnabled && inHeat ? "visible" : "none",
      );
    }
    if (map.getLayer(cityId("clusters"))) {
      map.setLayoutProperty(
        cityId("clusters"),
        "visibility",
        clustersEnabled && !inHeat ? "visible" : "none",
      );
    }
    for (const name of cityNames) {
      if (name === "clusters") continue;
      const isPointLayer = name in pointStyles;
      const vis = cityOn.includes(name) && !(inHeat && isPointLayer) ? "visible" : "none";
      if (map.getLayer(cityId(name)))
        map.setLayoutProperty(cityId(name), "visibility", vis);
    }
  }, [map, selected, cityOn, viewMode]);

  const toggleCity = (name: string) =>
    setCityOn((c) => (c.includes(name) ? c.filter((x) => x !== name) : [...c, name]));
  const toggleLayer = (id: string) =>
    setSelected((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const colorFor = (layer: string) =>
    lineStyles[layer]?.color ??
    pointStyles[layer]?.color ??
    (layer === "clusters" ? "#c8342a" : "#174787");

  const isFiltered = dateFrom !== MIN_DATE || dateTo !== MAX_DATE || cursorPct < 100;

  return (
    <div className="stageEnter">
      <div className="stageHeader" style={{ marginBottom: 16, paddingBottom: 14 }}>
        <h1 className="stageHeadline" style={{ marginTop: 0 }}>
          Mapa infrastruktury
        </h1>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {QUICK_SPOTS.map((spot) => (
            <button
              key={spot.name}
              type="button"
              className="btn btnSm"
              onClick={() =>
                runInspect(map, spot.lon, spot.lat, spot.problem, spot.name, true)
              }
            >
              <MapPin size={13} color="var(--vermilion)" /> {spot.name}
            </button>
          ))}
        </div>
      </div>

      <div className="mapWorkspace">
        {noGL ? (
          <iframe
            className="mapCanvas"
            title="Poznań w OpenStreetMap"
            src="https://www.openstreetmap.org/export/embed.html?bbox=16.83,52.37,17.02,52.45&layer=mapnik"
          />
        ) : (
          <div className="mapCanvas" ref={ref} aria-label="Mapa Poznania OpenStreetMap" />
        )}

        {/* Top-left compact controls: Heatmap | Punkty + Warstwy */}
        <div
          style={{
            position: "absolute",
            top: 14,
            left: 14,
            zIndex: 10,
            display: "flex",
            gap: 8,
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          <div
            className="segmented"
            style={{
              background: "rgba(255,255,255,0.95)",
              boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
            }}
          >
            <button
              type="button"
              className={viewMode === "heatmap" ? "segActive" : ""}
              onClick={() => setViewMode("heatmap")}
            >
              <Flame size={13} /> Mapa ciepła
            </button>
            <button
              type="button"
              className={viewMode === "points" ? "segActive" : ""}
              onClick={() => {
                setViewMode("points");
                if (!selected.includes("cases")) setSelected(["cases"]);
              }}
            >
              Punkty
            </button>
          </div>
          <button
            type="button"
            className="btn btnSm"
            style={{ background: "rgba(255,255,255,0.95)", boxShadow: "0 4px 12px rgba(0,0,0,0.08)" }}
            onClick={() => setLayersOpen((o) => !o)}
          >
            <Layers size={14} /> Warstwy ({cityOn.length + selected.length})
          </button>
          <button
            type="button"
            className="btn btnSm"
            style={{ background: "rgba(255,255,255,0.95)", boxShadow: "0 4px 12px rgba(0,0,0,0.08)" }}
            onClick={() => map?.easeTo({ ...city, duration: 400 })}
          >
            <LocateFixed size={14} /> Poznań
          </button>
        </div>

        {layersOpen && (
          <div
            className="mapOverlayLeft"
            style={{ top: 58, bottom: "auto", maxHeight: "calc(100% - 130px)" }}
          >
            <div
              style={{
                padding: "10px 14px",
                borderBottom: "1px solid var(--rule)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong style={{ fontSize: "0.82rem" }}>Warstwy OpenStreetMap</strong>
              <button
                type="button"
                className="iconBtn"
                style={{ width: 26, height: 26 }}
                onClick={() => setLayersOpen(false)}
              >
                <X size={14} />
              </button>
            </div>
            <div style={{ padding: 10, overflowY: "auto" }}>
              {layers.slice(0, 1).map((l) => (
                <label key={l.id} className="mapLayerRow">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <input
                      type="checkbox"
                      checked={selected.includes(l.id)}
                      onChange={() => toggleLayer(l.id)}
                    />
                    <span className="swatch" style={{ background: l.color }} />
                    <span>{l.label}</span>
                  </span>
                  <span className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                    {filteredCases.features.length}
                  </span>
                </label>
              ))}
              {cityMeta.map((m) => (
                <label key={m.layer} className="mapLayerRow">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <input
                      type="checkbox"
                      checked={cityOn.includes(m.layer)}
                      onChange={() => toggleCity(m.layer)}
                    />
                    <span
                      className={m.geometry === "line" ? "swatchLine" : "swatch"}
                      style={{
                        background: colorFor(m.layer),
                        border: m.layer === "crossing" ? "1.5px solid #11151c" : undefined,
                      }}
                    />
                    <span>
                      {m.label}
                      {zoomOut && denseLayers.includes(m.layer) && cityOn.includes(m.layer) && (
                        <small style={{ display: "block", color: "var(--amber)", fontSize: "0.68rem" }}>
                          przybliż mapę
                        </small>
                      )}
                    </span>
                  </span>
                  <span className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                    {m.layer === "clusters"
                      ? filteredClusters.features.length
                      : m.count.toLocaleString("pl-PL")}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* TIMELINE DOCK WITH DATE RANGE (Od X do Y) + PLAY ANIMATION */}
        {!noGL && (
          <div className="mapTimelineDock" role="region" aria-label="Zakres dat i oś czasu">
            <button
              type="button"
              className="iconBtn"
              style={{
                width: 30,
                height: 30,
                borderRadius: "50%",
                background: playing ? "var(--obsidian)" : "var(--surface)",
                color: playing ? "#ffffff" : "var(--ink)",
                borderColor: playing ? "var(--obsidian)" : "var(--rule-strong)",
              }}
              aria-label={playing ? "Zatrzymaj animację" : "Odtwórz oś czasu"}
              onClick={() => {
                if (!playing && cursorPct >= 100) setCursorPct(0);
                setPlaying((p) => !p);
              }}
            >
              {playing ? <Pause size={13} /> : <Play size={13} />}
            </button>

            <input
              type="date"
              aria-label="Data od"
              value={dateFrom}
              min={MIN_DATE}
              max={dateTo}
              style={{ padding: "4px 7px", fontSize: "0.74rem", borderRadius: 6 }}
              onChange={(e) => {
                setPlaying(false);
                if (e.target.value) setDateFrom(e.target.value);
              }}
            />

            <input
              type="range"
              min={0}
              max={100}
              step={0.2}
              value={cursorPct}
              aria-label="Postęp w wybranym zakresie dat"
              onChange={(e) => {
                setPlaying(false);
                setCursorPct(Number(e.target.value));
              }}
            />

            <input
              type="date"
              aria-label="Data do"
              value={dateTo}
              min={dateFrom}
              max={MAX_DATE}
              style={{ padding: "4px 7px", fontSize: "0.74rem", borderRadius: 6 }}
              onChange={(e) => {
                setPlaying(false);
                if (e.target.value) {
                  setDateTo(e.target.value);
                  setCursorPct(100);
                }
              }}
            />

            <span
              className="mono"
              style={{ fontSize: "0.73rem", color: "var(--ink-secondary)", whiteSpace: "nowrap" }}
            >
              {cursorPct < 100 ? activeEndIso : `${filteredClusters.features.length} skupisk`}
            </span>

            {isFiltered && (
              <button
                type="button"
                className="iconBtn"
                style={{ width: 26, height: 26, borderRadius: "50%" }}
                title="Pełny zakres dat"
                aria-label="Resetuj daty"
                onClick={() => {
                  setPlaying(false);
                  setDateFrom(MIN_DATE);
                  setDateTo(MAX_DATE);
                  setCursorPct(100);
                }}
              >
                <RotateCcw size={12} />
              </button>
            )}
          </div>
        )}

        {check && (
          <MapCheck
            check={check}
            onClose={() => {
              setCheck(null);
              map?.getSource<maplibregl.GeoJSONSource>("inspect-ring")?.setData(empty);
            }}
            onGoToInbox={onGoToInbox ? () => onGoToInbox(check.title) : undefined}
          />
        )}
      </div>

      {onGoToInbox && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
          <button
            type="button"
            className="btn btnPrimary"
            onClick={() => onGoToInbox(check?.title)}
          >
            Dalej: 03 Skrzynka <ArrowRight size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
