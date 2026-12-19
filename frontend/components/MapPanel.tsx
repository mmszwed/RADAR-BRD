"use client";
import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Geometry, GeoJsonProperties } from "geojson";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Layers,
  LocateFixed,
  MapPin,
} from "lucide-react";
import type { Api } from "./api";
import MapCheck, { type CheckResult, type CheckState } from "./MapCheck";

const city = { center: [16.925, 52.407] as [number, number], zoom: 12.6 };

const layers = [
  { id: "cases", label: "Przypadki SOR (strefa)", color: "#5e35d1" },
  { id: "infrastructure", label: "Infrastruktura zbioru", color: "#174787" },
  { id: "reports", label: "Zgłoszenia z portalu", color: "#c2740a" },
  { id: "works", label: "Remonty", color: "#675196" },
];
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };

const defaultCity = ["districts", "cycleway", "tram", "clusters", "counters"];
const denseLayers = ["crossing", "signal", "calming", "tram_crossing"];
const denseMinZoom = 13;

const lineStyles: Record<string, { color: string; width: number }> = {
  districts: { color: "#9da3ae", width: 1.1 },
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
  {
    name: "Most Teatralny",
    sub: "Torowisko · 5 SOR · sygnalizacja 2 m",
    lat: 52.4098,
    lon: 16.9129,
    problem: "tram_tracks",
  },
  {
    name: "Święty Marcin 33",
    sub: "212 zgłoszeń · 7 SOR · przejście 31 m",
    lat: 52.4077,
    lon: 16.9234,
    problem: "vehicle_on_sidewalk",
  },
  {
    name: "Rondo Kaponiera",
    sub: "64 zgłoszenia · 3 SOR",
    lat: 52.4075,
    lon: 16.91214,
    problem: "signal_fault",
  },
  {
    name: "Szamarzewskiego 42",
    sub: "50 zgłoszeń · 4 SOR",
    lat: 52.41138,
    lon: 16.89609,
    problem: "surface_defect",
  },
];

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
      {
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [coords] },
        properties: {},
      },
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, lat] },
        properties: {},
      },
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
  unknown,
  initialFocus,
  onGoToInbox,
}: {
  api: Api;
  q: string;
  unknown: number;
  initialFocus?: { lat: number; lon: number; label: string; problem?: string } | null;
  onGoToInbox?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const apiRef = useRef(api);
  const checkSeq = useRef(0);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [deckOpen, setDeckOpen] = useState(true);
  const [selected, setSelected] = useState(layers.map((l) => l.id));
  const [cityOn, setCityOn] = useState<string[]>([
    ...defaultCity,
    "crossing",
    "signal",
  ]);
  const [cityMeta, setCityMeta] = useState<CityLayer[]>([]);
  const [zoomOut, setZoomOut] = useState(false);
  const [check, setCheck] = useState<CheckState | null>(null);
  const [data, setData] = useState<FeatureCollection[]>([]);
  const [offline, setOffline] = useState(false);
  const [noGL, setNoGL] = useState(false);

  useEffect(() => {
    apiRef.current = api;
  }, [api]);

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
      const ring = m.getSource<maplibregl.GeoJSONSource>("inspect-ring");
      ring?.setData(makeCircleGeoJson(lng, lat, 100));
      if (fly) {
        m.flyTo({ center: [lng, lat], zoom: 15.6, duration: 650 });
      }
    }
    setCheck({
      title,
      coords: { lat, lon: lng },
      loading: true,
      error: "",
      result: null,
    });
    apiRef
      .current<CheckResult>(
        `/city/map/check?lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}&problem=${encodeURIComponent(problem)}`,
      )
      .then((result) => {
        if (seq === checkSeq.current)
          setCheck({
            title,
            coords: { lat, lon: lng },
            loading: false,
            error: "",
            result,
          });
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
          customAttribution: "© OpenStreetMap · CARTO · Miasto Poznań",
        },
        style: {
          version: 8,
          sources: {},
          layers: [
            {
              id: "background",
              type: "background",
              paint: { "background-color": "#efede7" },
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
      "bottom-right",
    );
    m.addControl(new maplibregl.ScaleControl({ maxWidth: 100 }), "bottom-left");

    m.on("error", (event) => {
      if ("sourceId" in event && event.sourceId === "basemap") setOffline(true);
    });

    const popup = (lngLat: maplibregl.LngLatLike, text: string) => {
      if (text) new maplibregl.Popup({ offset: 12 }).setLngLat(lngLat).setText(text).addTo(m);
    };

    m.on("load", () => {
      // Clean editorial monochrome light basemap (CARTO Positron)
      m.addSource("basemap", {
        type: "raster",
        tiles: [
          "https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png",
          "https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png",
        ],
        tileSize: 256,
        maxzoom: 19,
      });
      m.addLayer({
        id: "streets",
        type: "raster",
        source: "basemap",
        paint: { "raster-opacity": 0.94 },
      });

      for (const [name, s] of Object.entries(lineStyles)) {
        m.addSource(cityId(name), { type: "geojson", data: empty });
        m.addLayer({
          id: cityId(name),
          type: "line",
          source: cityId(name),
          layout: { "line-join": "round", "line-cap": "round", visibility: "none" },
          paint: { "line-color": s.color, "line-width": s.width, "line-opacity": 0.85 },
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
            ["interpolate", ["linear"], ["get", "report_count"], 10, 4, 200, 11],
            16,
            ["interpolate", ["linear"], ["get", "report_count"], 10, 10, 200, 26],
          ],
          "circle-opacity": 0.8,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.6,
        },
      });

      // Verification radius ring layer
      m.addSource("inspect-ring", { type: "geojson", data: empty });
      m.addLayer({
        id: "inspect-ring-fill",
        type: "fill",
        source: "inspect-ring",
        filter: ["==", "$type", "Polygon"],
        paint: { "fill-color": "#174787", "fill-opacity": 0.11 },
      });
      m.addLayer({
        id: "inspect-ring-line",
        type: "line",
        source: "inspect-ring",
        filter: ["==", "$type", "Polygon"],
        paint: {
          "line-color": "#174787",
          "line-width": 2,
          "line-dasharray": [3, 2],
        },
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
              String(p.address ?? p.problem_label ?? "Skupisko zgłoszeń"),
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
          paint: { "line-color": color, "line-width": 4.5 },
        });
        m.addLayer({
          id: id + "-point",
          type: "circle",
          source: id,
          filter: ["==", "$type", "Point"],
          paint: {
            "circle-color": color,
            "circle-radius": 8.5,
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2.8,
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
          if (props)
            popup(
              e.lngLat,
              [label, props.label, props.count ? `${props.count} przyp.` : ""]
                .filter(Boolean)
                .join(" · "),
            );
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

      setMap(m);
    });

    return () => {
      m.remove();
    };
  }, []);

  // Fly to initialFocus if passed from Stage 01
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
          src.setData(name === "clusters" ? withClusterColors(fc) : fc);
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
    let active = true;
    Promise.all(
      layers.map((l) =>
        api<FeatureCollection>("/map/features" + q + "&layer=" + l.id),
      ),
    )
      .then((result) => active && setData(result))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, q]);

  useEffect(() => {
    if (!map) return;
    layers.forEach(({ id }, i) =>
      map.getSource<maplibregl.GeoJSONSource>(id)?.setData(data[i] ?? empty),
    );
    if (!initialFocus && data.length) {
      const b = boundsFor(data);
      if (!b.isEmpty()) map.fitBounds(b, { padding: 70, maxZoom: 14, duration: 0 });
    }
  }, [map, data, initialFocus]);

  useEffect(() => {
    if (!map) return;
    for (const { id } of layers) {
      const vis = selected.includes(id) ? "visible" : "none";
      for (const key of [id + "-line", id + "-point"]) {
        if (map.getLayer(key)) map.setLayoutProperty(key, "visibility", vis);
      }
    }
    for (const name of cityNames) {
      const vis = cityOn.includes(name) ? "visible" : "none";
      if (map.getLayer(cityId(name)))
        map.setLayoutProperty(cityId(name), "visibility", vis);
    }
  }, [map, selected, cityOn]);

  const toggleCity = (name: string) =>
    setCityOn((curr) =>
      curr.includes(name) ? curr.filter((x) => x !== name) : [...curr, name],
    );
  const toggleLayer = (id: string) =>
    setSelected((curr) =>
      curr.includes(id) ? curr.filter((x) => x !== id) : [...curr, id],
    );

  const colorFor = (layer: string) =>
    lineStyles[layer]?.color ??
    pointStyles[layer]?.color ??
    (layer === "clusters" ? "#c8342a" : "#174787");

  return (
    <div className="stageEnter">
      <div className="stageHeader">
        <div>
          <div className="eyebrow eyebrowCobalt">
            ETAP 02 / 05 · WERYFIKACJA PRZESTRZENNA GIS · OPENSTREETMAP + POSTGIS
          </div>
          <h1 className="stageHeadline">
            Infrastruktura, która już istnieje — system odrzuca nietrafione wydatki
          </h1>
          <p className="stageLead">
            Kliknij dowolne skupisko, punkt SOR albo szybki skrót po lewej. System zmierzy
            rzeczywistą odległość do istniejących świateł, przejść i dróg rowerowych w Poznaniu.
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button
            type="button"
            className="btn"
            onClick={() => map?.easeTo({ ...city, duration: 450 })}
          >
            <LocateFixed size={15} /> Pokaż Poznań
          </button>
          <button
            type="button"
            className="btn btnPrimary"
            onClick={() =>
              runInspect(
                map,
                16.9129,
                52.4098,
                "tram_tracks",
                "Most Teatralny / Roosevelta",
                true,
              )
            }
          >
            <Crosshair size={15} /> Sprawdź Most Teatralny
          </button>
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
          <div
            className="mapCanvas"
            ref={ref}
            aria-label="Mapa warstw przestrzennych Poznania"
          />
        )}

        {/* Floating Left Deck */}
        {deckOpen ? (
          <div className="mapOverlayLeft">
            <div
              style={{
                padding: "12px 14px",
                borderBottom: "1px solid var(--rule)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span className="eyebrow" style={{ color: "var(--ink)" }}>
                <Layers size={13} /> WARSTWY I PUNKTY DEMO
              </span>
              <button
                type="button"
                className="iconBtn"
                style={{ width: 28, height: 28 }}
                onClick={() => setDeckOpen(false)}
                aria-label="Zwiń panel warstw"
              >
                <ChevronLeft size={15} />
              </button>
            </div>

            <div style={{ padding: "12px", overflowY: "auto", flex: 1, display: "grid", gap: 14 }}>
              <div>
                <div className="eyebrow" style={{ marginBottom: 7 }}>
                  SZYBKI SKOK (WERYFIKACJA GIS)
                </div>
                <div style={{ display: "grid", gap: 6 }}>
                  {QUICK_SPOTS.map((spot) => (
                    <button
                      key={spot.name}
                      type="button"
                      className="quickJumpChip"
                      onClick={() =>
                        runInspect(map, spot.lon, spot.lat, spot.problem, spot.name, true)
                      }
                    >
                      <div>
                        <div>{spot.name}</div>
                        <div style={{ fontSize: "0.68rem", color: "var(--ink-muted)", fontWeight: 500 }}>
                          {spot.sub}
                        </div>
                      </div>
                      <MapPin size={14} />
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>
                  STREFY MEDYCZNE I ZGŁOSZENIA
                </div>
                {layers.map((l, i) => {
                  const count = data[i]?.features.length ?? 0;
                  if (count === 0 && l.id !== "cases") return null;
                  return (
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
                        {count}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>
                  WARSTWY MIEJSKIE (OSM / POZNAŃ)
                </div>
                {cityMeta.map((m) => {
                  const isLine = m.geometry === "line";
                  return (
                    <label key={m.layer} className="mapLayerRow">
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <input
                          type="checkbox"
                          checked={cityOn.includes(m.layer)}
                          onChange={() => toggleCity(m.layer)}
                        />
                        <span
                          className={isLine ? "swatchLine" : "swatch"}
                          style={{
                            background: colorFor(m.layer),
                            border: m.layer === "crossing" ? "1.5px solid #11151c" : undefined,
                          }}
                        />
                        <span>
                          {m.label}
                          {zoomOut && denseLayers.includes(m.layer) && cityOn.includes(m.layer) && (
                            <span style={{ display: "block", fontSize: "0.67rem", color: "var(--amber)" }}>
                              przybliż mapę (zoom ≥ 13)
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                        {m.count.toLocaleString("pl-PL")}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="btn"
            style={{ position: "absolute", top: 14, left: 14, zIndex: 10 }}
            onClick={() => setDeckOpen(true)}
          >
            <ChevronRight size={15} /> Warstwy
          </button>
        )}

        {/* Floating Right GIS Inspector */}
        {check && (
          <MapCheck
            check={check}
            onClose={() => {
              setCheck(null);
              map?.getSource<maplibregl.GeoJSONSource>("inspect-ring")?.setData(empty);
            }}
            onGoToInbox={onGoToInbox}
          />
        )}
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginTop: 10,
          fontSize: "0.78rem",
          color: "var(--ink-muted)",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <span>
          Źródła warstw: OpenStreetMap (ODbL), granice osiedli i liczniki rowerowe ZDM Poznań.
          {offline && " · Podkład kafelkowy offline — aktywne lokalne warstwy GeoJSON."}
        </span>
        {unknown > 0 && (
          <span className="mono">
            {unknown} przypadków SOR bez ustalonej lokalizacji (niepokazane na mapie)
          </span>
        )}
      </div>

      <div className="flowBar">
        <div className="flowBarMeta">
          <strong>Etap 02 gotowy · Następny krok: Skrzynka Decyzji i Horyzontów</strong>
          <span>
            Rozpatrz rutynowe usterki zbiorczo jednym kliknięciem oraz przeanalizuj wnioski o zmiany
            z trzema horyzontami działań.
          </span>
        </div>
        {onGoToInbox && (
          <button
            type="button"
            className="btn"
            style={{ background: "#ffffff", color: "#11151c", borderColor: "#ffffff" }}
            onClick={onGoToInbox}
          >
            Przejdź do 03 · Skrzynka Decyzji <ArrowRight size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
