"use client";
import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

export default function CitizenPinMap({
  lat,
  lon,
  onPick,
}: {
  lat: number | null;
  lon: number | null;
  onPick: (lat: number, lon: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const onPickRef = useRef(onPick);
  const initCenterRef = useRef<[number, number]>([lon ?? 16.925, lat ?? 52.407]);

  useEffect(() => {
    onPickRef.current = onPick;
  }, [onPick]);

  useEffect(() => {
    if (!containerRef.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: containerRef.current,
        center: initCenterRef.current,
        zoom: 13.5,
        attributionControl: {
          compact: true,
          customAttribution: "© OpenStreetMap contributors",
        },
        style: {
          version: 8,
          sources: {
            osm: {
              type: "raster",
              tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
              tileSize: 256,
              maxzoom: 19,
            },
          },
          layers: [
            { id: "bg", type: "background", paint: { "background-color": "#efede7" } },
            {
              id: "streets",
              type: "raster",
              source: "osm",
              paint: { "raster-saturation": -0.3, "raster-opacity": 0.94 },
            },
          ],
        },
      });
    } catch {
      return;
    }

    m.on("click", (e) => {
      onPickRef.current(
        Number(e.lngLat.lat.toFixed(5)),
        Number(e.lngLat.lng.toFixed(5)),
      );
    });
    m.getCanvas().style.cursor = "crosshair";
    mapRef.current = m;

    return () => {
      markerRef.current?.remove();
      m.remove();
    };
  }, []);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon))
      return;
    if (!markerRef.current) {
      markerRef.current = new maplibregl.Marker({ color: "#c8342a" })
        .setLngLat([lon, lat])
        .addTo(m);
    } else {
      markerRef.current.setLngLat([lon, lat]);
    }
    m.easeTo({ center: [lon, lat], duration: 300 });
  }, [lat, lon]);

  return (
    <div
      ref={containerRef}
      aria-label="Kliknij na mapie OpenStreetMap Poznania, aby wskazać lokalizację"
      style={{
        width: "100%",
        height: 240,
        borderRadius: 10,
        overflow: "hidden",
        border: "1px solid var(--rule-strong)",
      }}
    />
  );
}
