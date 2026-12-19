"use client";
import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

export default function CitizenPinMap({
  lat,
  lon,
  onPick,
  fullHeight = false,
}: {
  lat: number | null;
  lon: number | null;
  onPick: (lat: number, lon: number) => void;
  fullHeight?: boolean;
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
        zoom: 14,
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

    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    m.on("click", (e) => {
      const nextLat = Number(e.lngLat.lat.toFixed(5));
      const nextLon = Number(e.lngLat.lng.toFixed(5));
      onPickRef.current(nextLat, nextLon);
      m.easeTo({
        center: [nextLon, nextLat],
        zoom: Math.max(m.getZoom(), 15),
        duration: 300,
      });
    });

    m.getCanvas().style.cursor = "crosshair";
    mapRef.current = m;

    return () => {
      markerRef.current?.remove();
      markerRef.current = null;
      m.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const m = mapRef.current;
    if (
      !m ||
      lat == null ||
      lon == null ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < 52.2 ||
      lat > 52.6 ||
      lon < 16.6 ||
      lon > 17.2
    ) {
      return;
    }

    if (!markerRef.current) {
      const marker = new maplibregl.Marker({ color: "#c8342a", draggable: true })
        .setLngLat([lon, lat])
        .addTo(m);
      marker.on("dragend", () => {
        const pos = marker.getLngLat();
        onPickRef.current(
          Number(pos.lat.toFixed(5)),
          Number(pos.lng.toFixed(5)),
        );
      });
      markerRef.current = marker;
    } else {
      markerRef.current.setLngLat([lon, lat]);
    }

    m.easeTo({
      center: [lon, lat],
      zoom: Math.max(m.getZoom(), 14.8),
      duration: 300,
    });
  }, [lat, lon]);

  return (
    <div
      ref={containerRef}
      aria-label="Kliknij na mapie OpenStreetMap Poznania lub przeciągnij pin, aby poprawić lokalizację"
      style={{
        width: "100%",
        height: fullHeight ? "100%" : 260,
        minHeight: fullHeight ? 420 : 260,
        borderRadius: fullHeight ? 0 : 10,
        overflow: "hidden",
        border: fullHeight ? "none" : "1px solid var(--rule-strong)",
      }}
    />
  );
}
