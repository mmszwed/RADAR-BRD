"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection } from "geojson";
import {
  Layers,
  LocateFixed,
  Pause,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import type { Api } from "./api";
import { HORIZON_LABEL, type CheckResult } from "./MapCheck";

const POZNAN = { center: [16.925, 52.407] as [number, number], zoom: 12.6 };
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };

const ABS_MIN = "2019-01-01";
const ABS_MAX = "2026-12-31";
const ABS_MIN_MS = Date.parse(ABS_MIN);
const ABS_MAX_MS = Date.parse(ABS_MAX);

const lineStyles: Record<string, { color: string; width: number; label: string }> = {
  districts: { color: "#8ba0b5", width: 1, label: "Granice osiedli" },
  cycleway: { color: "#005ca9", width: 2.5, label: "Drogi rowerowe" },
  tram: { color: "#2d4359", width: 2, label: "Torowiska" },
};

function dateToMs(iso: string) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : ABS_MIN_MS;
}

function pctToIso(pct: number): string {
  const clamped = Math.max(0, Math.min(100, pct));
  const ms = ABS_MIN_MS + ((ABS_MAX_MS - ABS_MIN_MS) * clamped) / 100;
  return new Date(ms).toISOString().slice(0, 10);
}

function isoToPct(iso: string): number {
  const ms = dateToMs(iso);
  return Math.max(0, Math.min(100, ((ms - ABS_MIN_MS) / (ABS_MAX_MS - ABS_MIN_MS)) * 100));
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
  datasetId,
  focusTarget,
  inspectionScope,
  onPointInspect,
}: {
  api: Api;
  datasetId: string;
  inspectionScope: string;
  focusTarget: { lat: number; lon: number; label: string; problem?: string } | null;
  onPointInspect?: (label: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef(api);
  const onInspectRef = useRef(onPointInspect);
  const seqRef = useRef(0);

  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [viewMode, setViewMode] = useState<"heatmap" | "points">("heatmap");
  const [layersOpen, setLayersOpen] = useState(false);
  const [enabledLines, setEnabledLines] = useState<string[]>(["districts"]);
  const [showSor, setShowSor] = useState(false);

  // Full cached clusters (used for smooth RAF playback) + server-filtered clusters for custom dates
  const [allClusters, setAllClusters] = useState<FeatureCollection>(empty);
  const [windowClusters, setWindowClusters] = useState<FeatureCollection | null>(null);
  const [rawSor, setRawSor] = useState<FeatureCollection>(empty);

  // Dual-thumb range slider (0..100 for BOTH start and end!)
  const [startPct, setStartPct] = useState(0);
  const [endPct, setEndPct] = useState(100);
  const [playing, setPlaying] = useState(false);
  const [playHeadPct, setPlayHeadPct] = useState(100);

  const [gisPanel, setGisPanel] = useState<{
    title: string;
    loading: boolean;
    result: CheckResult | null;
  } | null>(null);

  useEffect(() => {
    apiRef.current = api;
  }, [api]);

  useEffect(() => {
    onInspectRef.current = onPointInspect;
  }, [onPointInspect]);

  const dateFrom = pctToIso(startPct);
  const dateTo = pctToIso(endPct);
  const isCustomRange = startPct > 0.2 || endPct < 99.8;

  // Smooth 60fps requestAnimationFrame playback between startPct -> endPct
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    const span = Math.max(2, endPct - startPct);
    const durationMs = 10000;

    const tick = (now: number) => {
      const dt = Math.min(80, now - lastTs);
      lastTs = now;
      setPlayHeadPct((prev) => {
        const next = prev + (dt / durationMs) * span;
        return next >= endPct ? startPct : next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, startPct, endPct]);

  // Query real backend /city/map/layer/clusters?date_from=...&date_to=... when user narrows date window
  useEffect(() => {
    if (!map) return;
    if (!isCustomRange) {
      setWindowClusters(null);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      const q = `?date_from=${encodeURIComponent(dateFrom)}&date_to=${encodeURIComponent(dateTo)}`;
      apiRef
        .current<FeatureCollection>("/city/map/layer/clusters" + q)
        .then((fc) => {
          if (active) setWindowClusters(fc);
        })
        .catch(() => active && setWindowClusters(null));
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [map, dateFrom, dateTo, isCustomRange]);

  const activeEndPct = playing ? playHeadPct : endPct;
  const activeStartMs = dateToMs(dateFrom);
  const activeEndMs = dateToMs(pctToIso(activeEndPct));
  const activeDateLabel = pctToIso(activeEndPct);

  const visibleClusters = useMemo<FeatureCollection>(() => {
    // When not playing and server returned exact date-filtered clusters, use them directly!
    if (!playing && windowClusters) {
      return windowClusters;
    }
    const source = allClusters;
    const rampMs = Math.max(1000 * 60 * 60 * 24 * 75, (activeEndMs - activeStartMs) * 0.08);
    const feats = [];
    for (const f of source.features) {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const s = dateToMs(String(p.first_at ?? `${p.first_year ?? 2020}-01-01`));
      const e = dateToMs(String(p.last_at ?? ABS_MAX));
      if (s > activeEndMs || e < activeStartMs) continue;
      const progress = !playing
        ? 1
        : Math.min(1, Math.max(0.06, (activeEndMs - s) / rampMs));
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
  }, [allClusters, windowClusters, playing, activeStartMs, activeEndMs]);

  const visibleSor = useMemo<FeatureCollection>(() => {
    return {
      type: "FeatureCollection",
      features: rawSor.features.filter((f) => {
        const p = (f.properties ?? {}) as Record<string, unknown>;
        const rawDate = p.contact_date
          ? String(p.contact_date)
          : p.first_year
            ? `${p.first_year}-06-01`
            : null;
        if (!rawDate) return true;
        const t = dateToMs(rawDate);
        return t >= activeStartMs && t <= activeEndMs;
      }),
    };
  }, [rawSor, activeStartMs, activeEndMs]);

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
        `/city/map/check?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&problem=${encodeURIComponent(problem)}` +
          (title.startsWith("Punkt ") ? "" : `&street=${encodeURIComponent(title)}`),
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
          layers: [{ id: "bg", type: "background", paint: { "background-color": "#e9eff5" } }],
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
          "heatmap-opacity": 0.86,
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
          "circle-color": "#005ca9",
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["coalesce", ["get", "report_count"], 10],
            10,
            4.5,
            210,
            14,
          ],
          "circle-opacity": 0.82,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5,
        },
      });

      m.addSource("v2-sor", { type: "geojson", data: empty });
      m.addLayer({
        id: "v2-sor-pts",
        type: "circle",
        source: "v2-sor",
        layout: { visibility: "none" },
        paint: {
          "circle-color": "#d32f2f",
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
        paint: { "fill-color": "#005ca9", "fill-opacity": 0.1 },
      });
      m.addLayer({
        id: "v2-ring-line",
        type: "line",
        source: "v2-ring",
        paint: { "line-color": "#005ca9", "line-width": 1.8, "line-dasharray": [3, 2] },
      });

      m.on("click", (e) => {
        const hits = m.queryRenderedFeatures(e.point, {
          layers: ["v2-sor-pts", "v2-points"].filter((l) => Boolean(m.getLayer(l))),
        });
        const top = hits[0]?.properties;
        const label = String(
          top?.address ??
            top?.label ??
            `Punkt ${e.lngLat.lat.toFixed(4)}, ${e.lngLat.lng.toFixed(4)}`,
        );
        inspectPoint(
          m,
          e.lngLat.lng,
          e.lngLat.lat,
          hits[0]?.layer.id === "v2-sor-pts" ? "SOR" : String(top?.problem_code ?? "DZIURA"),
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

  // Load city GeoJSON layers + enrich cluster dates if backend omits them
  useEffect(() => {
    if (!map) return;
    let active = true;
    Promise.all([
      apiRef.current<FeatureCollection>("/city/map/layer/clusters").catch(() => empty),
      apiRef
        .current<{ items: { id: string; first_at: string | null; last_at: string | null }[] }>(
          "/city/clusters?limit=500",
        )
        .catch(() => ({ items: [] })),
    ]).then(([fc, meta]) => {
      if (!active) return;
      const dateById = new Map(meta.items.map((x) => [String(x.id), x]));
      const enriched: FeatureCollection = {
        type: "FeatureCollection",
        features: fc.features.map((f) => {
          const p = (f.properties ?? {}) as Record<string, unknown>;
          const m = dateById.get(String(p.id ?? ""));
          return {
            ...f,
            properties: {
              ...p,
              first_at: p.first_at ?? m?.first_at ?? "2020-01-01",
              last_at: p.last_at ?? m?.last_at ?? ABS_MAX,
            },
          };
        }),
      };
      setAllClusters(enriched);
    });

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

  // Load SOR points using REAL dataset UUID (never hardcoded ds-pitch!)
  useEffect(() => {
    if (!map || !datasetId) {
      setRawSor(empty);
      return;
    }
    let active = true;
    apiRef
      .current<FeatureCollection>(
        `/map/features?dataset_id=${encodeURIComponent(datasetId)}&layer=cases`,
      )
      .then((fc) => active && setRawSor(fc))
      .catch(() => active && setRawSor(empty));
    return () => {
      active = false;
    };
  }, [map, datasetId]);

  useEffect(() => {
    if (!map) return;
    map.getSource<maplibregl.GeoJSONSource>("v2-clusters")?.setData(visibleClusters);
    map.getSource<maplibregl.GeoJSONSource>("v2-sor")?.setData(visibleSor);
  }, [map, visibleClusters, visibleSor]);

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

  const closeInspection = useCallback(() => {
    ++seqRef.current;
    setGisPanel(null);
    map?.getSource<maplibregl.GeoJSONSource>("v2-ring")?.setData(empty);
  }, [map]);

  useEffect(() => {
    closeInspection();
  }, [closeInspection, inspectionScope]);

  useEffect(() => {
    if (!map || !focusTarget) return;
    // a case picked from the list: its proposals are already in the list, so only show the place on the map
    ++seqRef.current;
    setGisPanel(null);
    map.getSource<maplibregl.GeoJSONSource>("v2-ring")?.setData(makeCircle(focusTarget.lon, focusTarget.lat, 100));
    map.flyTo({ center: [focusTarget.lon, focusTarget.lat], zoom: 15.5, duration: 550 });
  }, [map, focusTarget]);

  const fillLeft = startPct;
  const fillWidth = Math.max(0, activeEndPct - startPct);

  return (
    <div className="v2MapPane">
      <div ref={containerRef} style={{ flex: 1, width: "100%", minHeight: 420 }} />

      {/* Top-left toolbar */}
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
          Mapa ciepła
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
            width: 230,
            background: "#ffffff",
            border: "1px solid var(--pzn-blue)",
            borderRadius: 4,
            padding: 10,
            display: "grid",
            gap: 6,
            fontSize: "0.8rem",
            boxShadow: "0 8px 22px rgba(15, 37, 60, 0.14)",
          }}
        >
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={showSor}
              onChange={() => {
                setShowSor((v) => !v);
                if (!showSor) setViewMode("points");
              }}
            />
            <span className="swatch" style={{ background: "#d32f2f" }} />
            <span>Zdarzenia SOR ({visibleSor.features.length})</span>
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

      {/* GIS verification inspector */}
      {gisPanel && (
        <section className="v2GisFloating" aria-label="Szczegóły miejsca">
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
              <div className="mono" style={{ fontSize: "0.66rem", color: "rgba(255,255,255,0.82)" }}>
                SMART CITY GIS · PROMIEŃ 100 M
              </div>
              <div style={{ fontSize: "0.86rem", fontWeight: 600 }}>{gisPanel.title}</div>
            </div>
            <button
              type="button"
              style={{ background: "none", border: 0, color: "#ffffff", padding: 4 }}
              onClick={closeInspection}
              aria-label="Zamknij"
            >
              <X size={15} />
            </button>
          </div>
          <div style={{ padding: "8px 12px" }}>
            {gisPanel.loading ? (
              <div style={{ fontSize: "0.8rem", color: "#5f7488", padding: "10px 0" }}>
                Sprawdzanie warstw OSM…
              </div>
            ) : (
              <>
              {gisPanel.result?.urgency && (
                <div
                  style={{ fontSize: "0.76rem", padding: "6px 0", borderBottom: "1px solid var(--pzn-border)" }}
                  title={gisPanel.result.urgency.parts.map((p) => `${p.name}: ${p.points}/${p.max} — ${p.detail}`).join("\n")}
                >
                  <strong>Pilność {gisPanel.result.urgency.score}/100</strong> · {gisPanel.result.urgency.level}
                </div>
              )}
              {gisPanel.result?.items.map((item) => {
                const isRej = item.status === "rejected";
                return (
                  <div
                    key={item.code}
                    style={{
                      padding: "8px 0",
                      borderBottom: "1px solid var(--pzn-border)",
                      fontSize: "0.78rem",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <span style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        <span className={`v2Tag ${isRej ? "v2TagRed" : ""}`}>
                          {isRej ? "NIE SPEŁNIA WARUNKÓW" : item.status === "justified" ? "SPEŁNIA WARUNKI" : "KONTROLA"}
                        </span>
                        {item.most_urgent && <span className="v2Tag v2TagUrgent">NAJPILNIEJSZE</span>}
                        {!isRej && item.horizon && <span className="v2Tag">{HORIZON_LABEL[item.horizon]}</span>}
                        {!isRej && item.evidence_grade === "E" && <span className="v2Tag">ocena ekspercka</span>}
                      </span>
                      {item.found && (
                        <span className="mono" style={{ fontWeight: 700, color: "var(--pzn-red)" }}>
                          {Math.round(item.found.distance_m)} m
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        fontWeight: 600,
                        marginTop: 4,
                        textDecoration: isRej ? "line-through" : "none",
                        color: isRej ? "#5f7488" : "var(--pzn-navy)",
                      }}
                    >
                      {item.title}
                    </div>
                  </div>
                );
              })}
              </>
            )}
          </div>
        </section>
      )}

      {/* DUAL-THUMB INTERACTIVE RANGE SLIDER (Od <-> Do in both directions) + SMOOTH PLAY */}
      <div className="v2MapFooter">
        <button
          type="button"
          className={`v2Btn ${playing ? "v2BtnSolid" : ""}`}
          style={{ width: 32, padding: 0 }}
          onClick={() => {
            if (!playing) {
              setPlayHeadPct(startPct);
            }
            setPlaying((p) => !p);
          }}
          aria-label={playing ? "Pauza" : "Odtwórz oś czasu"}
        >
          {playing ? <Pause size={13} /> : <Play size={13} />}
        </button>

        <input
          type="date"
          aria-label="Data od"
          value={dateFrom}
          min={ABS_MIN}
          max={dateTo}
          onChange={(e) => {
            setPlaying(false);
            if (e.target.value) {
              const next = Math.min(isoToPct(e.target.value), endPct - 0.5);
              setStartPct(Math.max(0, next));
            }
          }}
        />

        {/* Dual-thumb slider track */}
        <div className="dualRangeWrap" aria-label="Suwak zakresu dat Od–Do">
          <div className="dualRangeTrack">
            <div
              className="dualRangeFill"
              style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
            />
          </div>
          <input
            type="range"
            className="dualRangeInput"
            aria-label="Początek zakresu (Od)"
            min={0}
            max={100}
            step={0.2}
            value={startPct}
            style={{ zIndex: startPct > 90 ? 5 : 3 }}
            onChange={(e) => {
              setPlaying(false);
              const v = Math.min(Number(e.target.value), endPct - 0.5);
              setStartPct(Math.max(0, v));
            }}
          />
          <input
            type="range"
            className="dualRangeInput"
            aria-label="Koniec zakresu (Do)"
            min={0}
            max={100}
            step={0.2}
            value={playing ? playHeadPct : endPct}
            style={{ zIndex: 4 }}
            onChange={(e) => {
              setPlaying(false);
              const v = Math.max(Number(e.target.value), startPct + 0.5);
              setEndPct(Math.min(100, v));
            }}
          />
        </div>

        <input
          type="date"
          aria-label="Data do"
          value={playing ? activeDateLabel : dateTo}
          min={dateFrom}
          max={ABS_MAX}
          onChange={(e) => {
            setPlaying(false);
            if (e.target.value) {
              const next = Math.max(isoToPct(e.target.value), startPct + 0.5);
              setEndPct(Math.min(100, next));
            }
          }}
        />

        <span className="mono" style={{ fontSize: "0.73rem", color: "#4f6478", whiteSpace: "nowrap" }}>
          {visibleClusters.features.length} skupisk
        </span>

        {(isCustomRange || playing) && (
          <button
            type="button"
            className="v2Btn"
            style={{ width: 28, height: 28, padding: 0 }}
            title="Pełny zakres dat"
            aria-label="Resetuj daty"
            onClick={() => {
              setPlaying(false);
              setStartPct(0);
              setEndPct(100);
              setPlayHeadPct(100);
              setWindowClusters(null);
            }}
          >
            <RotateCcw size={12} />
          </button>
        )}
      </div>
    </div>
  );
}
