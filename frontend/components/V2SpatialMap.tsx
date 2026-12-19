"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection } from "geojson";
import {
  Flame,
  Layers,
  LocateFixed,
  Pause,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import type { Api } from "./api";
import type { CheckResult } from "./MapCheck";

const POZNAN = { center: [16.925, 52.407] as [number, number], zoom: 12.6 };
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };
const MIN_DATE = "2020-01-01";
const MAX_DATE = "2026-12-31";

const lineStyles: Record<string, { color: string; width: number; label: string }> = {
  districts: { color: "#8ba0b5", width: 1, label: "Granice osiedli" },
  cycleway: { color: "#005ca9", width: 2.5, label: "Drogi rowerowe" },
  tram: { color: "#2d4359", width: 2, label: "Torowiska" },
};

function dateToMs(iso: string) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : Date.parse(MIN_DATE);
}

function makeCircle(lon: number, lat: number, radiusM = 100): FeatureCollection {
  const pts = 48;
  const coords: [number, number][] = [];
  const km = radiusM / 1000;
  const dx = km / (111.32 * Math.cos((lat * Math.PI) / 180));
  const dy = km / 110.574;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * 2 * Math.PI;
    coords.push([lon + dx * Math.cos(a), lat + dy * Math.sin(a)]);
  }
  return {
    type: "FeatureCollection",
    features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [coords] }, properties: {} }],
  };
}

export default function V2SpatialMap({
  api,
  focusTarget,
  onPointInspect,
}: {
  api: Api;
  focusTarget: { lat: number; lon: number; label: string; problem?: string } | null;
  onPointInspect?: (label: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef(api);
  const onInspectRef = useRef(onPointInspect);
  const seqRef = useRef(0);

  useEffect(() => {
    onInspectRef.current = onPointInspect;
  }, [onPointInspect]);

  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [viewMode, setViewMode] = useState<"heatmap" | "points">("heatmap");
  const [layersOpen, setLayersOpen] = useState(false);
  const [enabledLines, setEnabledLines] = useState<string[]>(["districts"]);
  const [showSor, setShowSor] = useState(false);

  const [rawClusters, setRawClusters] = useState<FeatureCollection>(empty);
  const [rawSor, setRawSor] = useState<FeatureCollection>(empty);

  const [dateFrom, setDateFrom] = useState(MIN_DATE);
  const [dateTo, setDateTo] = useState(MAX_DATE);
  const [cursorPct, setCursorPct] = useState(100);
  const [playing, setPlaying] = useState(false);

  const [gisPanel, setGisPanel] = useState<{
    title: string;
    loading: boolean;
    result: CheckResult | null;
  } | null>(null);

  useEffect(() => {
    apiRef.current = api;
  }, [api]);

  const fromMs = dateToMs(dateFrom);
  const toMs = Math.max(fromMs, dateToMs(dateTo));
  const activeEndMs = fromMs + ((toMs - fromMs) * cursorPct) / 100;
  const activeEndIso = new Date(activeEndMs).toISOString().slice(0, 10);

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    const durationMs = 11000;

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
      const s = dateToMs(String(p.first_at ?? `${p.first_year ?? 2020}-01-01`));
      const e = dateToMs(String(p.last_at ?? MAX_DATE));
      if (s > activeEndMs || e < fromMs) continue;
      const progress = cursorPct >= 99.8 ? 1 : Math.min(1, Math.max(0.05, (activeEndMs - s) / rampMs));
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

  const filteredSor = useMemo<FeatureCollection>(() => {
    return {
      type: "FeatureCollection",
      features: rawSor.features.filter((f) => {
        const p = (f.properties ?? {}) as Record<string, unknown>;
        const t = dateToMs(`${p.first_year ?? 2021}-06-01`);
        return t >= fromMs && t <= activeEndMs;
      }),
    };
  }, [rawSor, fromMs, activeEndMs]);

  const inspectPoint = (
    m: maplibregl.Map | null,
    lon: number,
    lat: number,
    problem: string,
    title: string,
    fly = false,
  ) => {
    const seq = ++seqRef.current;
    if (m) {
      m.getSource<maplibregl.GeoJSONSource>("v2-ring")?.setData(makeCircle(lon, lat, 100));
      if (fly) m.flyTo({ center: [lon, lat], zoom: 15.5, duration: 550 });
    }
    setGisPanel({ title, loading: true, result: null });
    apiRef
      .current<CheckResult>(
        `/city/map/check?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&problem=${encodeURIComponent(problem)}`,
      )
      .then((result) => {
        if (seq === seqRef.current) setGisPanel({ title, loading: false, result });
      })
      .catch(() => {
        if (seq === seqRef.current) setGisPanel(null);
      });
  };

  useEffect(() => {
    if (!containerRef.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: containerRef.current,
        ...POZNAN,
        minZoom: 10,
        maxZoom: 19,
        attributionControl: { compact: true, customAttribution: "© OpenStreetMap contributors" },
        style: {
          version: 8,
          sources: {},
          layers: [{ id: "bg", type: "background", paint: { "background-color": "#f4f4f5" } }],
        },
      });
    } catch {
      return;
    }

    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

    m.on("load", () => {
      m.addSource("osm", {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        maxzoom: 19,
      });
      m.addLayer({
        id: "osm-streets",
        type: "raster",
        source: "osm",
        paint: { "raster-saturation": -0.35, "raster-opacity": 0.93 },
      });

      for (const [key, s] of Object.entries(lineStyles)) {
        m.addSource("line-" + key, { type: "geojson", data: empty });
        m.addLayer({
          id: "line-" + key,
          type: "line",
          source: "line-" + key,
          paint: { "line-color": s.color, "line-width": s.width, "line-opacity": 0.65 },
        });
      }

      m.addSource("v2-clusters", { type: "geojson", data: empty });
      m.addLayer({
        id: "v2-heat",
        type: "heatmap",
        source: "v2-clusters",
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
            0.8,
            210,
            1.5,
          ],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 10, 0.9, 15, 2.2],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 10, 18, 13, 30, 16, 44],
          "heatmap-opacity": 0.85,
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0,
            "rgba(255,255,255,0)",
            0.2,
            "rgba(254, 215, 170, 0.55)",
            0.45,
            "rgba(251, 146, 60, 0.78)",
            0.72,
            "rgba(217, 45, 32, 0.9)",
            1,
            "rgba(127, 29, 29, 0.98)",
          ],
        },
      });
      m.addLayer({
        id: "v2-points",
        type: "circle",
        source: "v2-clusters",
        layout: { visibility: "none" },
        paint: {
          "circle-color": "#09090b",
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["coalesce", ["get", "report_count"], 10],
            10,
            4.5,
            210,
            14,
          ],
          "circle-opacity": 0.8,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5,
        },
      });

      m.addSource("v2-sor", { type: "geojson", data: empty });
      m.addLayer({
        id: "v2-sor-pts",
        type: "circle",
        source: "v2-sor",
        paint: {
          "circle-color": "#d92d20",
          "circle-radius": 7.5,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2.2,
        },
      });

      m.addSource("v2-ring", { type: "geojson", data: empty });
      m.addLayer({
        id: "v2-ring-fill",
        type: "fill",
        source: "v2-ring",
        paint: { "fill-color": "#09090b", "fill-opacity": 0.08 },
      });
      m.addLayer({
        id: "v2-ring-line",
        type: "line",
        source: "v2-ring",
        paint: { "line-color": "#09090b", "line-width": 1.5, "line-dasharray": [3, 2] },
      });

      m.on("click", (e) => {
        const hits = m.queryRenderedFeatures(e.point, {
          layers: ["v2-sor-pts", "v2-points"].filter((l) => Boolean(m.getLayer(l))),
        });
        const top = hits[0]?.properties;
        const label = String(
          top?.address ?? top?.label ?? `Punkt ${e.lngLat.lat.toFixed(4)}, ${e.lngLat.lng.toFixed(4)}`,
        );
        inspectPoint(
          m,
          e.lngLat.lng,
          e.lngLat.lat,
          String(top?.problem_code ?? "surface_defect"),
          label,
        );
        if (top?.address || top?.label) onInspectRef.current?.(label);
      });

      setMap(m);
    });

    return () => {
      m.remove();
    };
  }, []);

  // Load real Poznań GeoJSON layers
  useEffect(() => {
    if (!map) return;
    let active = true;
    apiRef
      .current<FeatureCollection>("/city/map/layer/clusters")
      .then((fc) => active && setRawClusters(fc))
      .catch(() => undefined);
    apiRef
      .current<FeatureCollection>("/map/features?dataset_id=ds-pitch&layer=cases")
      .then((fc) => active && setRawSor(fc))
      .catch(() => undefined);
    for (const key of Object.keys(lineStyles)) {
      apiRef
        .current<FeatureCollection>("/city/map/layer/" + key)
        .then((fc) => {
          if (active) map.getSource<maplibregl.GeoJSONSource>("line-" + key)?.setData(fc);
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [map]);

  useEffect(() => {
    if (!map) return;
    map.getSource<maplibregl.GeoJSONSource>("v2-clusters")?.setData(filteredClusters);
    map.getSource<maplibregl.GeoJSONSource>("v2-sor")?.setData(filteredSor);
  }, [map, filteredClusters, filteredSor]);

  useEffect(() => {
    if (!map) return;
    if (map.getLayer("v2-heat"))
      map.setLayoutProperty("v2-heat", "visibility", viewMode === "heatmap" ? "visible" : "none");
    if (map.getLayer("v2-points"))
      map.setLayoutProperty("v2-points", "visibility", viewMode === "points" ? "visible" : "none");
    if (map.getLayer("v2-sor-pts"))
      map.setLayoutProperty(
        "v2-sor-pts",
        "visibility",
        showSor && viewMode === "points" ? "visible" : "none",
      );
    for (const key of Object.keys(lineStyles)) {
      if (map.getLayer("line-" + key))
        map.setLayoutProperty(
          "line-" + key,
          "visibility",
          enabledLines.includes(key) ? "visible" : "none",
        );
    }
  }, [map, viewMode, showSor, enabledLines]);

  useEffect(() => {
    if (!map || !focusTarget) return;
    inspectPoint(
      map,
      focusTarget.lon,
      focusTarget.lat,
      focusTarget.problem ?? "tram_tracks",
      focusTarget.label,
      true,
    );
  }, [map, focusTarget]);

  const isFiltered = dateFrom !== MIN_DATE || dateTo !== MAX_DATE || cursorPct < 100;

  return (
    <div className="v2MapPane">
      <div ref={containerRef} style={{ flex: 1, width: "100%", minHeight: 420 }} />

      {/* Crisp sharp top-left toolbar */}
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
        <button
          type="button"
          className={`v2Btn ${viewMode === "heatmap" ? "v2BtnSolid" : ""}`}
          onClick={() => setViewMode("heatmap")}
        >
          <Flame size={13} /> Mapa ciepła
        </button>
        <button
          type="button"
          className={`v2Btn ${viewMode === "points" ? "v2BtnSolid" : ""}`}
          onClick={() => {
            setViewMode("points");
            setShowSor(true);
          }}
        >
          Punkty
        </button>
        <button
          type="button"
          className="v2Btn"
          onClick={() => setLayersOpen((o) => !o)}
        >
          <Layers size={13} /> Warstwy
        </button>
        <button
          type="button"
          className="v2Btn"
          onClick={() => map?.easeTo({ ...POZNAN, duration: 400 })}
          title="Centruj na Poznań"
        >
          <LocateFixed size={13} />
        </button>
      </div>

      {layersOpen && (
        <div
          style={{
            position: "absolute",
            top: 50,
            left: 12,
            zIndex: 11,
            width: 220,
            background: "#ffffff",
            border: "1px solid #09090b",
            borderRadius: 2,
            padding: 10,
            display: "grid",
            gap: 6,
            fontSize: "0.8rem",
          }}
        >
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={showSor} onChange={() => setShowSor((v) => !v)} />
            <span className="swatch" style={{ background: "#d92d20" }} />
            <span>Zdarzenia SOR ({filteredSor.features.length})</span>
          </label>
          {Object.entries(lineStyles).map(([key, s]) => (
            <label key={key} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={enabledLines.includes(key)}
                onChange={() =>
                  setEnabledLines((curr) =>
                    curr.includes(key) ? curr.filter((x) => x !== key) : [...curr, key],
                  )
                }
              />
              <span className="swatchLine" style={{ background: s.color }} />
              <span>{s.label}</span>
            </label>
          ))}
        </div>
      )}

      {/* Stark GIS verification inspector floating top-right of map */}
      {gisPanel && (
        <div className="v2GisFloating">
          <div
            style={{
              padding: "10px 12px",
              background: "var(--pzn-blue)",
              color: "#ffffff",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
            }}
          >
            <div>
              <div className="mono" style={{ fontSize: "0.66rem", color: "rgba(255,255,255,0.8)" }}>
                SMART CITY GIS · PROMIEŃ 100 M
              </div>
              <div style={{ fontSize: "0.86rem", fontWeight: 600 }}>{gisPanel.title}</div>
            </div>
            <button
              type="button"
              style={{ background: "none", border: 0, color: "#ffffff", padding: 4 }}
              onClick={() => {
                setGisPanel(null);
                map?.getSource<maplibregl.GeoJSONSource>("v2-ring")?.setData(empty);
              }}
              aria-label="Zamknij"
            >
              <X size={15} />
            </button>
          </div>
          <div style={{ padding: "8px 12px" }}>
            {gisPanel.loading ? (
              <div style={{ fontSize: "0.8rem", color: "#71717a", padding: "10px 0" }}>
                Sprawdzanie warstw OSM…
              </div>
            ) : (
              gisPanel.result?.items.map((item) => {
                const isRej = item.status === "rejected";
                return (
                  <div
                    key={item.code}
                    style={{
                      padding: "8px 0",
                      borderBottom: "1px solid #ececee",
                      fontSize: "0.78rem",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <span className={`v2Tag ${isRej ? "v2TagRed" : ""}`}>
                        {isRej ? "ODRZUCONE" : item.status === "justified" ? "ZASADNE" : "KONTROLA"}
                      </span>
                      {item.found && (
                        <span className="mono" style={{ fontWeight: 700, color: "#d92d20" }}>
                          {item.found.distance_m} m
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        fontWeight: 600,
                        marginTop: 4,
                        textDecoration: isRej ? "line-through" : "none",
                        color: isRej ? "#71717a" : "#09090b",
                      }}
                    >
                      {item.title}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Flush bottom date range + playback bar */}
      <div className="v2MapFooter">
        <button
          type="button"
          className={`v2Btn ${playing ? "v2BtnSolid" : ""}`}
          style={{ width: 32, padding: 0 }}
          onClick={() => {
            if (!playing && cursorPct >= 100) setCursorPct(0);
            setPlaying((p) => !p);
          }}
          aria-label={playing ? "Pauza" : "Odtwórz"}
        >
          {playing ? <Pause size={13} /> : <Play size={13} />}
        </button>
        <input
          type="date"
          aria-label="Od"
          value={dateFrom}
          min={MIN_DATE}
          max={dateTo}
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
          onChange={(e) => {
            setPlaying(false);
            setCursorPct(Number(e.target.value));
          }}
        />
        <input
          type="date"
          aria-label="Do"
          value={dateTo}
          min={dateFrom}
          max={MAX_DATE}
          onChange={(e) => {
            setPlaying(false);
            if (e.target.value) {
              setDateTo(e.target.value);
              setCursorPct(100);
            }
          }}
        />
        <span className="mono" style={{ fontSize: "0.74rem", color: "#52525b", whiteSpace: "nowrap" }}>
          {cursorPct < 100 ? activeEndIso : `${filteredClusters.features.length} skupisk`}
        </span>
        {isFiltered && (
          <button
            type="button"
            className="v2Btn"
            style={{ width: 28, height: 28, padding: 0 }}
            onClick={() => {
              setPlaying(false);
              setDateFrom(MIN_DATE);
              setDateTo(MAX_DATE);
              setCursorPct(100);
            }}
            aria-label="Resetuj daty"
          >
            <RotateCcw size={12} />
          </button>
        )}
      </div>
    </div>
  );
}
