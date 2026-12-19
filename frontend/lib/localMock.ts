import fs from "fs";
import path from "path";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { generateValidDocx, generateValidPdf } from "./docGen";

// Local realistic mock engine backed by real Poznań OSM GeoJSON + CSV assets
// Used ONLY when RADAR_LOCAL_MOCK=1 (no Docker / local UI development).

const DATA_ROOT = path.resolve(process.cwd(), "..", "prototypes", "dane_miejskie");

function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function firstCoord(g: Geometry): [number, number] | null {
  if (g.type === "Point") return [g.coordinates[0], g.coordinates[1]];
  if (g.type === "LineString" && g.coordinates[0])
    return [g.coordinates[0][0], g.coordinates[0][1]];
  if (g.type === "Polygon" && g.coordinates[0]?.[0])
    return [g.coordinates[0][0][0], g.coordinates[0][0][1]];
  if (g.type === "MultiLineString" && g.coordinates[0]?.[0])
    return [g.coordinates[0][0][0], g.coordinates[0][0][1]];
  if (g.type === "MultiPolygon" && g.coordinates[0]?.[0]?.[0])
    return [g.coordinates[0][0][0][0], g.coordinates[0][0][0][1]];
  return null;
}

const layerCache = new Map<string, FeatureCollection>();

function readJsonFile(relPath: string): unknown | null {
  const full = path.join(DATA_ROOT, relPath);
  if (!fs.existsSync(full)) return null;
  try {
    return JSON.parse(fs.readFileSync(full, "utf8"));
  } catch {
    return null;
  }
}

function loadCounters(): FeatureCollection {
  if (layerCache.has("counters")) return layerCache.get("counters")!;
  const full = path.join(DATA_ROOT, "liczniki_rowerowe.csv");
  const features: Feature[] = [];
  if (fs.existsSync(full)) {
    const lines = fs.readFileSync(full, "utf8").split(/\r?\n/).slice(1);
    for (const line of lines) {
      if (!line.trim()) continue;
      const [id, nazwa, lon, lat, avg, total] = line.split(";");
      const x = Number(lon),
        y = Number(lat);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        features.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: [x, y] },
          properties: {
            id,
            name: nazwa,
            daily_avg: Math.round(Number(avg) || 0),
            total: Math.round(Number(total) || 0),
          },
        });
      }
    }
  }
  const fc: FeatureCollection = { type: "FeatureCollection", features };
  layerCache.set("counters", fc);
  return fc;
}

function loadHotspotsClusters(): FeatureCollection {
  if (layerCache.has("clusters")) return layerCache.get("clusters")!;
  const features: Feature[] = [];
  // Inject hero pitch hotspots first so they are always prominent on the map
  const heroClusters = [
    {
      id: "cl-sw-marcin-33",
      lat: 52.4077,
      lon: 16.9234,
      problem_code: "vehicle_on_sidewalk",
      problem_label: "Pojazd na chodniku lub drodze",
      address: "Święty Marcin 33",
      district: "Stare Miasto",
      report_count: 212,
      support_sum: 418,
      handler: "Straż Miejska",
      sor_cases: 7,
      first_at: "2020-02-14",
      last_at: "2026-11-18",
      radius_m: 19,
    },
    {
      id: "cl-most-teatralny",
      lat: 52.4098,
      lon: 16.9129,
      problem_code: "tram_tracks",
      problem_label: "Przejazd przez torowisko i kolizje na węźle",
      address: "Most Teatralny / Roosevelta",
      district: "Jeżyce",
      report_count: 94,
      support_sum: 263,
      handler: "ZDM / MPK",
      sor_cases: 5,
      first_at: "2020-05-11",
      last_at: "2026-10-30",
      radius_m: 20,
    },
    {
      id: "cl-szamarzewskiego",
      lat: 52.41138,
      lon: 16.89609,
      problem_code: "surface_defect",
      problem_label: "Uszkodzony chodnik / nawierzchnia",
      address: "Szamarzewskiego 42",
      district: "Jeżyce",
      report_count: 50,
      support_sum: 123,
      handler: "ZDM",
      sor_cases: 4,
      first_at: "2021-05-15",
      last_at: "2026-08-26",
      radius_m: 18,
    },
    {
      id: "cl-kaponiera",
      lat: 52.4075,
      lon: 16.91214,
      problem_code: "signal_fault",
      problem_label: "Uszkodzony znak / sygnalizacja",
      address: "Rondo Kaponiera",
      district: "Jeżyce",
      report_count: 64,
      support_sum: 184,
      handler: "ZDM",
      sor_cases: 3,
      first_at: "2021-03-19",
      last_at: "2026-09-12",
      radius_m: 20,
    },
  ];
  for (const h of heroClusters) {
    const firstYear = Number(h.first_at.slice(0, 4)) || 2020;
    const peakHour =
      h.problem_code === "vehicle_on_sidewalk"
        ? 8
        : h.problem_code === "tram_tracks"
          ? 16
          : h.problem_code === "signal_fault"
            ? 17
            : 13;
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [h.lon, h.lat] },
      properties: { ...h, first_year: firstYear, peak_hour: peakHour },
    });
  }

  const full = path.join(DATA_ROOT, "hotspoty_zgloszen.csv");
  if (fs.existsSync(full)) {
    const lines = fs.readFileSync(full, "utf8").split(/\r?\n/).slice(1, 180);
    let idx = 0;
    for (const line of lines) {
      if (!line.trim()) continue;
      const parts = line.split(";");
      const lat = Number(parts[0]),
        lon = Number(parts[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const sub = parts[3] || "uszkodzony chodnik/ulica";
      const code = sub.includes("sygnal")
        ? "signal_fault"
        : sub.includes("chodnik")
          ? "surface_defect"
          : sub.includes("parkow") || sub.includes("pojazd")
            ? "vehicle_on_sidewalk"
            : "obstacle";
      const firstAt = parts[9] || "2022-01-10";
      const firstYear = Number(firstAt.slice(0, 4)) || (2020 + (idx % 6));
      const peakHour = 7 + ((idx * 3) % 14);
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, lat] },
        properties: {
          id: `cl-csv-${idx++}`,
          problem_code: code,
          problem_label: sub,
          address: parts[6] || "Poznań",
          district: parts[7] || "Poznań",
          report_count: Number(parts[4]) || 12,
          support_sum: Number(parts[5]) || 4,
          handler: parts[8] || "ZDM",
          first_at: firstAt,
          last_at: parts[10] || "2026-10-01",
          first_year: firstYear,
          peak_hour: peakHour,
          radius_m: 20,
          sor_cases: idx < 12 ? (idx % 3) + 1 : 0,
        },
      });
    }
  }
  const fc: FeatureCollection = { type: "FeatureCollection", features };
  layerCache.set("clusters", fc);
  return fc;
}

function loadOsmLayer(name: string): FeatureCollection {
  if (layerCache.has(name)) return layerCache.get(name)!;
  if (name === "counters") return loadCounters();
  if (name === "clusters") return loadHotspotsClusters();

  const fileMap: Record<string, string> = {
    districts: "osiedla.json",
    cycleway: path.join("osm", "drogi_rowerowe.geojson"),
    tram: path.join("osm", "torowiska_tramwajowe.geojson"),
    crossing: path.join("osm", "przejscia_dla_pieszych.geojson"),
    signal: path.join("osm", "sygnalizacja_swietlna.geojson"),
    calming: path.join("osm", "uspokojenie_ruchu.geojson"),
    tram_crossing: path.join("osm", "przejazdy_przez_tory.geojson"),
  };

  const rel = fileMap[name];
  if (!rel) return { type: "FeatureCollection", features: [] };
  const parsed = readJsonFile(rel) as FeatureCollection | null;
  if (!parsed || !Array.isArray(parsed.features)) {
    return { type: "FeatureCollection", features: [] };
  }
  const normalized: FeatureCollection = {
    type: "FeatureCollection",
    features: parsed.features.map((f) => ({
      ...f,
      properties: {
        ...(f.properties ?? {}),
        name:
          (f.properties as Record<string, unknown>)?.name ??
          (f.properties as Record<string, unknown>)?.nazwa ??
          (f.properties as Record<string, unknown>)?.highway ??
          name,
        kind:
          (f.properties as Record<string, unknown>)?.highway ??
          (f.properties as Record<string, unknown>)?.railway ??
          name,
      },
    })),
  };
  layerCache.set(name, normalized);
  return normalized;
}

function filterBbox(fc: FeatureCollection, bboxParam: string | null): FeatureCollection {
  if (!bboxParam) return fc;
  const [w, s, e, n] = bboxParam.split(",").map(Number);
  if (![w, s, e, n].every(Number.isFinite)) return fc;
  return {
    type: "FeatureCollection",
    features: fc.features.filter((f) => {
      const c = firstCoord(f.geometry);
      if (!c) return false;
      return c[0] >= w && c[0] <= e && c[1] >= s && c[1] <= n;
    }),
  };
}

function nearestInLayer(
  layerName: string,
  lat: number,
  lon: number,
  maxRadiusM: number,
): { name: string; distance_m: number } | null {
  const fc = loadOsmLayer(layerName);
  let best: { name: string; distance_m: number } | null = null;
  for (const f of fc.features) {
    const c = firstCoord(f.geometry);
    if (!c) continue;
    // quick bounding box reject (~0.005 deg)
    if (Math.abs(c[1] - lat) > 0.006 || Math.abs(c[0] - lon) > 0.009) continue;
    const d = haversineM(lat, lon, c[1], c[0]);
    if (d <= maxRadiusM && (!best || d < best.distance_m)) {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      best = {
        name: String(p.name || p.kind || layerName),
        distance_m: Math.round(d),
      };
    }
  }
  return best;
}

// --- Stateful demo store ---

const DATASETS = [
  { id: "ds-pitch", name: "SOR · demo z miejscami (pitch)", mode: "synthetic" as const },
  { id: "ds-sample", name: "Próbka SOR · Poznań", mode: "synthetic" as const },
  { id: "ds-syn-a", name: "Wariant A · 10 000 przypadków (2025)", mode: "synthetic" as const },
];

const SOR_POINTS: FeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [16.9235, 52.4076] },
      properties: {
        label: "Święty Marcin 33 · Hulajnoga elektryczna · upadek",
        count: 7,
        source: "SOR · pitch (syntetyczne)",
        vehicle: "e_scooter",
        mechanism: "fall",
        first_year: 2021,
        peak_hour: 8,
      },
    },
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [16.9129, 52.4099] },
      properties: {
        label: "Most Teatralny · Rower · ugrzęźnięcie koła w szynie",
        count: 5,
        source: "SOR · pitch (syntetyczne)",
        vehicle: "bicycle",
        mechanism: "fall",
        first_year: 2022,
        peak_hour: 16,
      },
    },
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [16.8962, 52.4114] },
      properties: {
        label: "Szamarzewskiego 42 · Rower · nierówność nawierzchni",
        count: 4,
        source: "SOR · pitch (syntetyczne)",
        vehicle: "bicycle",
        mechanism: "fall",
        first_year: 2023,
        peak_hour: 14,
      },
    },
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [16.9122, 52.4075] },
      properties: {
        label: "Rondo Kaponiera · Hulajnoga · kolizja z pojazdem",
        count: 3,
        source: "SOR · pitch (syntetyczne)",
        vehicle: "e_scooter",
        mechanism: "collision_motor_vehicle",
        first_year: 2023,
        peak_hour: 17,
      },
    },
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [16.9045, 52.4139] },
      properties: {
        label: "Kościelna / Dąbrowskiego · Rower · przeszkoda",
        count: 3,
        source: "SOR · pitch (syntetyczne)",
        vehicle: "bicycle",
        mechanism: "collision_other",
        first_year: 2024,
        peak_hour: 12,
      },
    },
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [16.9288, 52.3942] },
      properties: {
        label: "Spychalskiego / Wilda · Hulajnoga · ubytek nawierzchni",
        count: 2,
        source: "SOR · pitch (syntetyczne)",
        vehicle: "e_scooter",
        mechanism: "fall",
        first_year: 2025,
        peak_hour: 19,
      },
    },
  ],
};

interface MockInboxItem {
  id: string;
  kind: "defect" | "request";
  status: "new" | "approved" | "rejected";
  problem_code: string;
  problem_label: string;
  title: string;
  address: string;
  district: string;
  report_count: number;
  support_sum: number;
  sor_cases: number;
  recipient: string;
  recipient_reason: string;
  threshold_reason: string;
  first_at: string;
  last_at: string;
  latitude: number;
  longitude: number;
  radius_m: number;
  years: { year: number; count: number }[];
  statuses: { label: string; count: number }[];
  handlers: { name: string; count: number }[];
  sor_examples: { label: string; vehicle: string; mechanism: string; contact_date: string }[];
  counters: { name: string; daily_avg: number; distance_m: number }[];
  horizons: {
    immediate: { title: string; unit: string; status: "justified" | "rejected" | "no_check" | "proposed"; reason: string }[];
    organizational: { title: string; unit: string; status: "justified" | "rejected" | "no_check" | "proposed"; reason: string }[];
    infrastructure: { title: string; unit: string; status: "justified" | "rejected" | "no_check" | "proposed"; reason: string }[];
  };
  history: { at: string; actor: string; action: string; reason: string }[];
}

function createInitialState() {
  return {
  thresholds: {
    defect: { min_reports: 10 },
    request: { min_reports: 25, min_sor_cases: 1 },
  },
  thresholdMeta: {
    updated_by: "system · konfiguracja demo",
    updated_at: "2026-12-19T12:00:00Z",
    note: "Progi demonstracyjne dla Miasta Poznania — w pełni edytowalne przez kierownika / urzędnika BRD.",
  },
  inbox: [
    {
      id: "inb-req-sw-marcin",
      kind: "request",
      status: "new",
      problem_code: "vehicle_on_sidewalk",
      problem_label: "Pojazd na chodniku lub drodze",
      title: "Pojazd na chodniku lub drodze · Święty Marcin 33",
      address: "Święty Marcin 33",
      district: "Stare Miasto",
      report_count: 212,
      support_sum: 418,
      sor_cases: 7,
      recipient: "Miejski Inżynier Ruchu",
      recipient_reason:
        "94% dotychczasowych zgłoszeń kierowano do Straży Miejskiej — doraźne interwencje nie zatrzymują narastania zjawiska (×22 w 5 lat). Wymagana stała zmiana organizacji parkowania.",
      threshold_reason:
        "Przekroczono oba progi wniosku: 212 zgłoszeń mieszkańców (próg: 25) oraz 7 potwierdzonych zdarzeń SOR w promieniu 100 m (próg: 1).",
      first_at: "2020-02-14",
      last_at: "2026-11-18",
      latitude: 52.4077,
      longitude: 16.9234,
      radius_m: 19,
      years: [
        { year: 2020, count: 3 },
        { year: 2021, count: 14 },
        { year: 2022, count: 27 },
        { year: 2023, count: 44 },
        { year: 2024, count: 56 },
        { year: 2025, count: 68 },
      ],
      statuses: [
        { label: "Zakończone interwencją (kod 4)", count: 168 },
        { label: "Przekazane do patrolu (kod 2)", count: 31 },
        { label: "Oczekujące (kod 1)", count: 13 },
      ],
      handlers: [
        { name: "Straż Miejska Miasta Poznania", count: 199 },
        { name: "Zarząd Dróg Miejskich", count: 11 },
        { name: "Miejski Inżynier Ruchu", count: 2 },
      ],
      sor_examples: [
        { label: "Omijanie zaparkowanego auta na chodniku · upadek", vehicle: "Hulajnoga elektryczna", mechanism: "Upadek", contact_date: "2025-09-14" },
        { label: "Zajechanie drogi rowerzystce w strefie dostaw", vehicle: "Rower", mechanism: "Kolizja z pojazdem", contact_date: "2025-07-03" },
        { label: "Potrącenie pieszego przy zjeździe z chodnika", vehicle: "Hulajnoga elektryczna", mechanism: "Kolizja z pieszym", contact_date: "2025-05-22" },
        { label: "Upadek na krawężniku przy ominięciu przeszkody", vehicle: "Rower", mechanism: "Upadek", contact_date: "2024-10-11" },
      ],
      counters: [
        { name: "Poznań - Plac Wolności", daily_avg: 1345, distance_m: 340 },
        { name: "Poznań - [R6] Grunwaldzka/Święcickiego", daily_avg: 1484, distance_m: 780 },
      ],
      horizons: {
        immediate: [
          {
            title: "Wzmożone kontrole w godzinach dostaw (7:00–10:00)",
            unit: "Straż Miejska",
            status: "justified",
            reason: "Krótkoterminowe odblokowanie ciągu pieszego i rowerowego do czasu wdrożenia fizycznych barier.",
          },
          {
            title: "Tymczasowe wygrodzenie narożnika słupkami U-12c",
            unit: "ZDM",
            status: "proposed",
            reason: "Natychmiastowe przywrócenie trójkąta widoczności przy skrzyżowaniu.",
          },
        ],
        organizational: [
          {
            title: "Reorganizacja zatok dostawczych i korekta oznakowania B-36",
            unit: "Miejski Inżynier Ruchu",
            status: "justified",
            reason: "Eliminacja przyczyny wjeżdżania pojazdów dostawczych na chodnik; brak analogicznej korekty w ostatnich 24 mies.",
          },
          {
            title: "Wprowadzenie strefy zamieszkania / ograniczenia tonażu w kwartale",
            unit: "Miejski Inżynier Ruchu",
            status: "proposed",
            reason: "Spójne z ruchem 1 345 rowerzystów/dobę na sąsiednim Placu Wolności.",
          },
        ],
        infrastructure: [
          {
            title: "Wyznaczenie nowego przejścia dla pieszych",
            unit: "ZDM / MIR",
            status: "rejected",
            reason: "ODRZUCONE PRZEZ MAPĘ: oznakowane przejście dla pieszych (OSM) istnieje już 31 m dalej — dodanie kolejnego nie rozwiązuje problemu zastawionego chodnika.",
          },
          {
            title: "Budowa nowej sygnalizacji świetlnej",
            unit: "ZDM",
            status: "rejected",
            reason: "ODRZUCONE PRZEZ MAPĘ: sygnalizacja świetlna funkcjonuje 44 m dalej na skrzyżowaniu.",
          },
          {
            title: "Fizyczna separacja krawężnikiem najazdowym + zieleń niska",
            unit: "ZDM / ZZM",
            status: "justified",
            reason: "Trwałe uniemożliwienie nielegalnego parkowania bez powielania istniejącej infrastruktury.",
          },
        ],
      },
      history: [
        { at: "2026-12-19T12:05:00Z", actor: "silnik-reguł · v3.2", action: "Utworzono wniosek ze skupiska #cl-sw-marcin-33", reason: "212 zgłoszeń + 7 SOR w 100 m" },
        { at: "2026-12-19T12:05:02Z", actor: "gis-validator · PostGIS", action: "Odrzucono 2 redundantne działania", reason: "Przejście 31 m, sygnalizacja 44 m (OSM)" },
      ],
    },
    {
      id: "inb-req-most-teatralny",
      kind: "request",
      status: "new",
      problem_code: "tram_tracks",
      problem_label: "Przejazd przez torowisko i kolizje na węźle",
      title: "Przejazd przez torowisko · Most Teatralny / Roosevelta",
      address: "Most Teatralny / Roosevelta",
      district: "Jeżyce",
      report_count: 94,
      support_sum: 263,
      sor_cases: 5,
      recipient: "Zarząd Dróg Miejskich · Wydział Inżynierii",
      recipient_reason:
        "Powtarzające się upadki rowerzystów w rowkach szyn tramwajowych (5 przypadków SOR) mimo istniejącej sygnalizacji. Konieczne wkładki gumowe lub korekta kąta przejazdu.",
      threshold_reason:
        "94 zgłoszenia w skupisku (próg: 25) + 5 przypadków SOR z mechanizmem 'upadek na torowisku' (próg: 1).",
      first_at: "2020-05-11",
      last_at: "2026-10-30",
      latitude: 52.4098,
      longitude: 16.9129,
      radius_m: 20,
      years: [
        { year: 2020, count: 6 },
        { year: 2021, count: 9 },
        { year: 2022, count: 14 },
        { year: 2023, count: 18 },
        { year: 2024, count: 21 },
        { year: 2025, count: 26 },
      ],
      statuses: [
        { label: "Rozpatrzone — bez zmiany geometrii", count: 71 },
        { label: "W analizie MPK / ZDM", count: 16 },
        { label: "Nowe", count: 7 },
      ],
      handlers: [
        { name: "ZDM Poznań", count: 52 },
        { name: "MPK Poznań", count: 34 },
        { name: "Straż Miejska", count: 8 },
      ],
      sor_examples: [
        { label: "Wpadnięcie przedniego koła w szynę tramwajową · złamanie obojczyka", vehicle: "Rower", mechanism: "Upadek", contact_date: "2025-08-19" },
        { label: "Poślizg na mokrej szynie na przejeździe · uraz głowy", vehicle: "Hulajnoga elektryczna", mechanism: "Poślizg", contact_date: "2025-06-04" },
        { label: "Upadek przy ostrym kącie przecięcia torowiska", vehicle: "Rower", mechanism: "Upadek", contact_date: "2025-04-28" },
      ],
      counters: [
        { name: "Poznań - [R6] Grunwaldzka/Święcickiego", daily_avg: 1484, distance_m: 410 },
        { name: "Poznań - Plac Wolności", daily_avg: 1345, distance_m: 620 },
      ],
      horizons: {
        immediate: [
          {
            title: "Audyt stanu gumowych wkładek przyszynowych i doraźne uzupełnienie ubytków",
            unit: "MPK / ZDM",
            status: "justified",
            reason: "Obecność przejazdu w OSM nie gwarantuje ciągłości wkładek — wymagana inspekcja w terenie.",
          },
        ],
        organizational: [
          {
            title: "Oznakowanie poziome P-23 z wyprowadzeniem kąta najazdu >60°",
            unit: "Miejski Inżynier Ruchu",
            status: "justified",
            reason: "Koryguje tor jazdy rowerzystów i zmniejsza ryzyko zakleszczenia opony.",
          },
        ],
        infrastructure: [
          {
            title: "Budowa nowej sygnalizacji świetlnej",
            unit: "ZDM",
            status: "rejected",
            reason: "ODRZUCONE PRZEZ MAPĘ: sygnalizacja świetlna stoi już 2 m dalej — należy sprawdzić fazowanie, nie stawiać kolejnej.",
          },
          {
            title: "Budowa nowej drogi rowerowej wzdłuż węzła",
            unit: "ZDM",
            status: "rejected",
            reason: "ODRZUCONE PRZEZ MAPĘ: droga rowerowa (OSM) przebiega już 9 m od punktu zdarzeń.",
          },
          {
            title: "Montaż systemowych wkładek przeciwkleszczeniowych w torowisku",
            unit: "MPK / PIM",
            status: "justified",
            reason: "Bezpośrednio adresuje mechanizm urazowy potwierdzony w 5 kartach SOR.",
          },
        ],
      },
      history: [
        { at: "2026-12-19T12:05:00Z", actor: "silnik-reguł · v3.2", action: "Utworzono wniosek ze skupiska #cl-most-teatralny", reason: "94 zgłoszenia + 5 SOR" },
        { at: "2026-12-19T12:05:01Z", actor: "gis-validator · PostGIS", action: "Odrzucono 2 redundantne działania", reason: "Sygnalizacja 2 m, droga rowerowa 9 m (OSM)" },
      ],
    },
    {
      id: "inb-req-szamarzewskiego",
      kind: "request",
      status: "new",
      problem_code: "surface_defect",
      problem_label: "Uszkodzony chodnik / nawierzchnia",
      title: "Degradacja nawierzchni i uskoki · Szamarzewskiego 42",
      address: "Szamarzewskiego 42",
      district: "Jeżyce",
      report_count: 50,
      support_sum: 123,
      sor_cases: 4,
      recipient: "Zarząd Dróg Miejskich",
      recipient_reason:
        "50 zgłoszeń z lat 2021–2026 w jednym skupisku (promień 18 m) wskazuje na nieskuteczność doraźnego łatania — wymagany remont odcinkowy.",
      threshold_reason: "50 zgłoszeń mieszkańców (próg: 25) + 4 przypadki SOR w pobliżu.",
      first_at: "2021-05-15",
      last_at: "2026-08-26",
      latitude: 52.41138,
      longitude: 16.89609,
      radius_m: 18,
      years: [
        { year: 2021, count: 4 },
        { year: 2022, count: 7 },
        { year: 2023, count: 11 },
        { year: 2024, count: 13 },
        { year: 2025, count: 15 },
      ],
      statuses: [
        { label: "Doraźnie załatane", count: 38 },
        { label: "W kolejce ZDM", count: 12 },
      ],
      handlers: [{ name: "ZDM Poznań", count: 50 }],
      sor_examples: [
        { label: "Wjechanie kołem hulajnogi w zapadniętą studzienkę", vehicle: "Hulajnoga elektryczna", mechanism: "Upadek", contact_date: "2025-07-21" },
        { label: "Upadek z roweru na pękniętej płycie chodnikowej", vehicle: "Rower", mechanism: "Upadek", contact_date: "2025-04-12" },
      ],
      counters: [{ name: "Poznań - [R2] Dąbrowskiego/Przybyszewskiego Pn", daily_avg: 675, distance_m: 510 }],
      horizons: {
        immediate: [
          { title: "Zabezpieczenie zapadniętej studzienki i wyrównanie krawędzi", unit: "ZDM · Utrzymanie", status: "justified", reason: "Natychmiastowe usunięcie progu powodującego upadki." },
        ],
        organizational: [
          { title: "Inspekcja nośności podbudowy z udziałem Aquanet", unit: "ZDM / Aquanet", status: "proposed", reason: "Powtarzalność w tym samym punkcie sugeruje podmycie podbudowy." },
        ],
        infrastructure: [
          { title: "Wprowadzenie progu zwalniającego", unit: "ZDM", status: "rejected", reason: "ODRZUCONE PRZEZ MAPĘ: element uspokojenia ruchu znajduje się już 18 m dalej." },
          { title: "Kompleksowa wymiana warstwy ścieralnej na odcinku 60 m", unit: "ZDM", status: "justified", reason: "Zakończy cykl wieloletnich doraźnych napraw." },
        ],
      },
      history: [
        { at: "2026-12-19T12:05:00Z", actor: "silnik-reguł · v3.2", action: "Utworzono wniosek", reason: "50 zgłoszeń + 4 SOR" },
      ],
    },
    {
      id: "inb-def-1",
      kind: "defect",
      status: "new",
      problem_code: "surface_defect",
      problem_label: "Uszkodzony chodnik / ulica",
      title: "Ubytek nawierzchni jezdni · ul. Strzyżowska 14",
      address: "Strzyżowska 14",
      district: "Krzesiny-Pokrzywno-Garaszewo",
      report_count: 51,
      support_sum: 137,
      sor_cases: 0,
      recipient: "Zarząd Dróg Miejskich",
      recipient_reason: "Dominujący podmiot obsługujący w tym skupisku (ZDM — 100% zgłoszeń).",
      threshold_reason: "51 zgłoszeń usterkowych w promieniu 20 m (próg usterki: 10).",
      first_at: "2021-02-20",
      last_at: "2026-07-24",
      latitude: 52.35455,
      longitude: 16.98538,
      radius_m: 19,
      years: [
        { year: 2022, count: 8 },
        { year: 2023, count: 12 },
        { year: 2024, count: 14 },
        { year: 2025, count: 17 },
      ],
      statuses: [{ label: "Przyjęte", count: 51 }],
      handlers: [{ name: "ZDM Poznań", count: 51 }],
      sor_examples: [],
      counters: [],
      horizons: {
        immediate: [{ title: "Naprawa cząstkowa ubytku masą bitumiczną", unit: "ZDM", status: "justified", reason: "Rutynowa usterka utrzymaniowa — kwalifikuje się do szybkiego zlecenia." }],
        organizational: [],
        infrastructure: [],
      },
      history: [{ at: "2026-12-19T12:05:00Z", actor: "silnik-reguł", action: "Utworzono usterkę", reason: "51 zgłoszeń, 0 SOR" }],
    },
    {
      id: "inb-def-2",
      kind: "defect",
      status: "new",
      problem_code: "signal_fault",
      problem_label: "Uszkodzony znak / sygnalizacja",
      title: "Przekrzywiony znak D-6 i brak odblasku · ul. Wawrzyniaka 19",
      address: "Wawrzyniaka 19",
      district: "Jeżyce",
      report_count: 34,
      support_sum: 42,
      sor_cases: 0,
      recipient: "Zarząd Dróg Miejskich",
      recipient_reason: "Dominujący podmiot obsługujący (ZDM — 97%).",
      threshold_reason: "34 zgłoszenia usterkowe (próg: 10).",
      first_at: "2023-05-30",
      last_at: "2026-09-17",
      latitude: 52.40843,
      longitude: 16.89852,
      radius_m: 14,
      years: [
        { year: 2023, count: 6 },
        { year: 2024, count: 12 },
        { year: 2025, count: 16 },
      ],
      statuses: [{ label: "Otwarte", count: 34 }],
      handlers: [{ name: "ZDM Poznań", count: 34 }],
      sor_examples: [],
      counters: [],
      horizons: {
        immediate: [{ title: "Prostowanie słupka i wymiana tarczy znaku D-6", unit: "ZDM", status: "justified", reason: "Szybka naprawa w ramach bieżącego utrzymania." }],
        organizational: [],
        infrastructure: [],
      },
      history: [{ at: "2026-12-19T12:05:00Z", actor: "silnik-reguł", action: "Utworzono usterkę", reason: "34 zgłoszenia" }],
    },
    {
      id: "inb-def-3",
      kind: "defect",
      status: "new",
      problem_code: "surface_defect",
      problem_label: "Uszkodzony chodnik / ulica",
      title: "Zapadnięta kostka na drodze rowerowej · ul. Dereniowa",
      address: "Dereniowa 8",
      district: "Szczepankowo-Spławie-Krzesinki",
      report_count: 43,
      support_sum: 223,
      sor_cases: 0,
      recipient: "Zarząd Dróg Miejskich",
      recipient_reason: "Dominujący podmiot obsługujący (ZDM).",
      threshold_reason: "43 zgłoszenia i 223 poparcia mieszkańców.",
      first_at: "2022-02-28",
      last_at: "2026-11-24",
      latitude: 52.36202,
      longitude: 17.03148,
      radius_m: 16,
      years: [
        { year: 2022, count: 7 },
        { year: 2023, count: 10 },
        { year: 2024, count: 12 },
        { year: 2025, count: 14 },
      ],
      statuses: [{ label: "Przyjęte", count: 43 }],
      handlers: [{ name: "ZDM Poznań", count: 43 }],
      sor_examples: [],
      counters: [],
      horizons: {
        immediate: [{ title: "Przełożenie zapadniętej kostki brukowej na odcinku 8 m²", unit: "ZDM", status: "justified", reason: "Rutynowa usterka nawierzchni." }],
        organizational: [],
        infrastructure: [],
      },
      history: [{ at: "2026-12-19T12:05:00Z", actor: "silnik-reguł", action: "Utworzono usterkę", reason: "43 zgłoszenia" }],
    },
    {
      id: "inb-def-4",
      kind: "defect",
      status: "new",
      problem_code: "signal_fault",
      problem_label: "Uszkodzony znak / sygnalizacja",
      title: "Niesprawny przycisk dla pieszych · Aleje Solidarności",
      address: "Aleje Solidarności",
      district: "Winiary",
      report_count: 33,
      support_sum: 29,
      sor_cases: 0,
      recipient: "Zarząd Transportu Miejskiego",
      recipient_reason: "Dominujący podmiot obsługujący w bazie Smart City (ZTM).",
      threshold_reason: "33 zgłoszenia usterkowe (próg: 10).",
      first_at: "2021-06-22",
      last_at: "2026-10-24",
      latitude: 52.43597,
      longitude: 16.92001,
      radius_m: 12,
      years: [
        { year: 2023, count: 9 },
        { year: 2024, count: 11 },
        { year: 2025, count: 13 },
      ],
      statuses: [{ label: "Przyjęte", count: 33 }],
      handlers: [{ name: "Zarząd Transportu Miejskiego", count: 33 }],
      sor_examples: [],
      counters: [],
      horizons: {
        immediate: [{ title: "Wymiana detektora przyciskowego na przejściu", unit: "ZTM / ZDM", status: "justified", reason: "Usterka osprzętu sygnalizacji." }],
        organizational: [],
        infrastructure: [],
      },
      history: [{ at: "2026-12-19T12:05:00Z", actor: "silnik-reguł", action: "Utworzono usterkę", reason: "33 zgłoszenia" }],
    },
  ] as MockInboxItem[],
  citizenModeration: [
    {
      id: "cit-demo-1",
      description: "Głęboki ubytek asfaltu na wjeździe na drogę rowerową przy Moście Teatralnym — już dwukrotnie ktoś tam upadł.",
      latitude: 52.4096,
      longitude: 16.9134,
      nearby: 4,
      has_photo: true,
      photoDataUrl: null as string | null,
      status: "received" as "received" | "published" | "dismissed",
      receipt: "POZ-8419",
    },
  ],
  officialCases: [
    {
      id: "case-brd-2026-01",
      label: "Torowiska tramwajowe · Most Teatralny i centrum",
      status: "in_review",
      priority: 1,
      version: 2,
      doc_version: 2,
      recipient: "Miejski Inżynier Ruchu · Urząd Miasta Poznania",
      subject: "Wniosek o korektę geometrii przejazdów rowerowych przez torowiska tramwajowe",
      requested_action:
        "Montaż systemowych wkładek przeciwkleszczeniowych oraz korekta oznakowania poziomego P-23 pod kątem >60° na węźle Most Teatralny.",
      justification:
        "Zestawienie danych klinicznych SOR (5 potwierdzonych urazów, w tym 2 złamania obojczyka) oraz 94 zgłoszeń mieszkańców Smart City wskazuje na powtarzalny mechanizm zakleszczenia koła. Weryfikacja GIS odrzuciła budowę nowej sygnalizacji (istnieje 2 m dalej).",
      history: [
        { to_status: "draft", created_at: "2026-12-18T09:15:00Z", reason: "Utworzono projekt z paszportu problemu", actor: "Urzędnik · demo" },
        { to_status: "in_review", created_at: "2026-12-19T11:30:00Z", reason: "Zweryfikowano adresata i załączono dowody GIS", actor: "Urzędnik · demo" },
      ],
    },
  ],
  reviews: [
    {
      id: "rev-001",
      case_id: "sor-9a4c210e",
      route: "partial" as const,
      ruleset_version: "reguly-v3.2 + Bielik-11B-v3.0",
      llm_reasons: ["missing_location", "injury_findings"],
      errors: [],
      version: 1,
      notes: [
        {
          source_ref: "SOR/2025/08/19 · Karta wywiadu",
          text: "Pacjent lat 34 przywieziony przez ZRM po upadku z roweru miejskiego przy przejeździe przez torowisko na Moście Teatralnym. Przednie koło ugrzęzło w szynie. W badaniu RTG potwierdzono złamanie trzonu obojczyka lewego bez przemieszczenia. Bez utraty przytomności, wykluczono uraz głowy.",
        },
      ],
      result: {
        vehicle: "bicycle",
        participant_role: "rider",
        mechanism: "fall",
        reported_circumstances: "tram_tracks",
        age_band: "30-39",
        injury_findings: [
          { type: "fracture", assertion: "confirmed", quote: "potwierdzono złamanie trzonu obojczyka lewego" },
          { type: "head_injury", assertion: "excluded", quote: "wykluczono uraz głowy" },
        ],
        evidence_quotes: [
          "upadku z roweru miejskiego",
          "przejeździe przez torowisko na Moście Teatralnym",
          "potwierdzono złamanie trzonu obojczyka lewego",
          "wykluczono uraz głowy",
        ],
        field_sources: {
          vehicle: "rules",
          mechanism: "rules",
          reported_circumstances: "rules",
          age_band: "rules",
          injury_findings: "bielik_pcss",
        },
      },
      proposal: null,
    },
    {
      id: "rev-002",
      case_id: "sor-4f8b771c",
      route: "rules" as const,
      ruleset_version: "reguly-v3.2 (bez wywołania LLM)",
      llm_reasons: [],
      errors: [],
      version: 1,
      notes: [
        {
          source_ref: "SOR/2025/09/14 · Notatka lekarska",
          text: "Kobieta 27 l., jazda na hulajnodze elektrycznej po chodniku na ul. Święty Marcin 33. Podczas omijania zaparkowanego samochodu dostawczego uderzyła w krawężnik i upadła. Rozpoznanie: stłuczenie stawu łokciowego prawego oraz otarcie naskórka kolana. Wypisana do domu.",
        },
      ],
      result: {
        vehicle: "e_scooter",
        participant_role: "rider",
        mechanism: "fall",
        reported_circumstances: "obstacle",
        age_band: "18-29",
        injury_findings: [
          { type: "contusion", assertion: "confirmed", quote: "stłuczenie stawu łokciowego prawego" },
          { type: "abrasion", assertion: "confirmed", quote: "otarcie naskórka kolana" },
        ],
        evidence_quotes: [
          "hulajnodze elektrycznej",
          "omijania zaparkowanego samochodu dostawczego",
          "stłuczenie stawu łokciowego prawego",
        ],
        field_sources: {
          vehicle: "rules",
          mechanism: "rules",
          reported_circumstances: "rules",
          age_band: "rules",
          injury_findings: "rules",
        },
      },
      proposal: null,
    },
  ],
  };
}

const g = globalThis as unknown as {
  __radarMockState?: ReturnType<typeof createInitialState>;
};
const state = (g.__radarMockState ??= createInitialState());

function buildDocument(item: MockInboxItem) {
  const rejected = [
    ...item.horizons.immediate,
    ...item.horizons.organizational,
    ...item.horizons.infrastructure,
  ].filter((h) => h.status === "rejected");

  return {
    number: `BRD/POZ/2026/${item.id.slice(-4).toUpperCase()}`,
    date: "19.12.2026",
    recipient: item.recipient,
    subject: `${item.kind === "request" ? "Wniosek o podjęcie działań systemowych BRD" : "Zlecenie usunięcia usterki drogowej"} — ${item.address} (${item.district})`,
    body: [
      `W oparciu o wieloźródłową analizę RADAR BRD Poznań wnioskujemy o podjęcie skoordynowanych działań w rejonie ${item.address} (${item.district}).`,
      `W okresie ${item.first_at} – ${item.last_at} zarejestrowano ${item.report_count} unikalnych zgłoszeń mieszkańców (suma poparć: ${item.support_sum}) skupionych w promieniu ${item.radius_m} m${item.sor_cases > 0 ? ` oraz ${item.sor_cases} zanonimizowanych przypadków urazowych ze zbioru SOR w promieniu 100 m` : ""}.`,
      item.recipient_reason,
      rejected.length
        ? `O co NIE wnioskujemy i dlaczego: po automatycznej weryfikacji w warstwach GIS (OpenStreetMap / PostGIS) wykluczono działania redundantne — ${rejected.map((r) => `${r.title} (${r.reason})`).join("; ")}.`
        : "Weryfikacja w warstwach przestrzennych nie wykazała kolizji z istniejącą infrastrukturą.",
    ],
    evidence: [
      { label: "Zgłoszenia Smart City (po deduplikacji)", value: `${item.report_count} (poparcie: ${item.support_sum})` },
      { label: "Zdarzenia SOR w promieniu 100 m", value: `${item.sor_cases} (zbiór syntetyczny demo)` },
      { label: "Okres obserwacji", value: `${item.first_at} – ${item.last_at}` },
      { label: "Dominujący dotychczasowy realizator", value: item.handlers[0]?.name ?? "—" },
      { label: "Wskazany adresat pisma", value: item.recipient },
    ],
    horizons: [
      {
        horizon: "Horyzont doraźny",
        items: item.horizons.immediate.map((x) => `[${x.status}] ${x.title} (${x.unit}) — ${x.reason}`),
      },
      {
        horizon: "Horyzont organizacyjny",
        items: item.horizons.organizational.map((x) => `[${x.status}] ${x.title} (${x.unit}) — ${x.reason}`),
      },
      {
        horizon: "Horyzont infrastrukturalny",
        items: item.horizons.infrastructure.map((x) => `[${x.status}] ${x.title} (${x.unit}) — ${x.reason}`),
      },
    ],
    sources: [
      "Smart City Poznań (dane otwarte 2019–2026, CC0)",
      "OpenStreetMap — warstwy infrastruktury Poznania (ODbL)",
      "Liczniki rowerowe Miasta Poznania (dane otwarte)",
      "Zanonimizowane agregaty SOR (próbka syntetyczna demo)",
    ],
    limitations: [
      "Zgłoszenia publiczne nie zawierają pełnej treści opisowej — klasyfikacja na podstawie kategorii i podkategorii.",
      "Katalog działań oraz progi mają charakter wspomagający decyzję i wymagają zatwierdzenia przez uprawnionego urzędnika.",
    ],
  };
}

function buildPassport(item: MockInboxItem) {
  return {
    ...item,
    sor: {
      dataset: "SOR · demo z miejscami (pitch)",
      cases: item.sor_cases,
      examples: item.sor_examples,
    },
    sources: [
      { name: "Smart City Poznań", detail: "124 819 wierszy (2019–2026)", url: "https://www.poznan.pl" },
      { name: "OpenStreetMap · Poznań", detail: "Warstwy infrastruktury GIS (ODbL)", url: "https://www.openstreetmap.org" },
      { name: "Liczniki rowerowe ZDM", detail: "38 punktów pomiarowych", url: "https://www.poznan.pl" },
      { name: "Strefa SOR (agregat zanonimizowany)", detail: "Brak danych osobowych w strefie miejskiej", url: null },
    ],
    document: buildDocument(item),
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

// Tiny valid SVG placeholder for demo citizen photo
const DEMO_PHOTO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
  <rect width="640" height="400" fill="#2c3038"/>
  <rect x="0" y="210" width="640" height="190" fill="#3c424d"/>
  <path d="M0 245 L640 245" stroke="#d9d5cc" stroke-width="4" stroke-dasharray="28 18"/>
  <ellipse cx="320" cy="305" rx="95" ry="34" fill="#181b20" stroke="#c8342a" stroke-width="3"/>
  <ellipse cx="320" cy="305" rx="68" ry="20" fill="#0f1115"/>
  <rect x="24" y="24" width="310" height="44" rx="4" fill="#11151c" fill-opacity="0.86"/>
  <text x="40" y="51" fill="#f4f2ec" font-family="monospace" font-size="14">EXIF/GPS USUNIĘTE · 52.4096, 16.9134</text>
</svg>`;

export async function handleLocalMock(req: Request, pathSegments: string[]): Promise<Response> {
  const url = new URL(req.url);
  const sub = "/" + pathSegments.slice(1).join("/");
  const method = req.method.toUpperCase();
  const auth = req.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim() || "demo-analyst";
  const role =
    token === "demo-officer"
      ? "officer"
      : token === "demo-manager"
        ? "manager"
        : "analyst";
  const actor =
    role === "officer"
      ? "Urzędnik · demo"
      : role === "manager"
        ? "Kierownik · demo"
        : "Analityk · demo";

  if (sub === "/health/ready") return json({ status: "ok", mode: "local-mock" });
  if (sub === "/session") return json({ role, actor, demo: true, llm_mode: "pcss" });
  if (sub === "/datasets") return json({ items: DATASETS, total: DATASETS.length, offset: 0, limit: 200 });

  if (sub === "/analytics/summary") {
    const ds = url.searchParams.get("dataset_id") || "ds-pitch";
    if (ds === "ds-syn-a") {
      return json({
        dataset_quality: { imported_cases: 10000, approved_cases: 9412, review_cases: 588, rejected_cases: 0 },
        case_count: 10000,
        confirmed_injury_case_count: 7814,
        confirmed_location_count: 0,
        unknown_location_count: 10000,
        unknown_age_count: 412,
        unknown_event_date_count: 10000,
        period_start: "2025-01-01",
        period_end: "2025-12-31",
        limitations: ["Zbiór syntetyczny do testów wydajnościowych i porównania wariantów A/B."],
        top_problem: { label: "Nierówności nawierzchni", case_count: 4620, denominator: 10000 },
      });
    }
    return json({
      dataset_quality: { imported_cases: 69, approved_cases: 62, review_cases: state.reviews.length, rejected_cases: 5 },
      case_count: 69,
      confirmed_injury_case_count: 54,
      confirmed_location_count: 61,
      unknown_location_count: 8,
      unknown_age_count: 3,
      unknown_event_date_count: 6,
      period_start: "2024-03-01",
      period_end: "2026-11-30",
      limitations: [
        "Przypadki SOR w zbiorze prezentacyjnym są syntetyczne (RODO / tajemnica medyczna).",
        "Lokalizacje demonstracyjne powiązane z ulicami Poznania do weryfikacji GIS.",
      ],
      top_problem: { label: "Przeszkody i pojazdy na chodnikach / drogach", case_count: 24, denominator: 69 },
    });
  }

  if (sub === "/analytics/breakdown") {
    const groupBy = url.searchParams.get("group_by") || "vehicle";
    const map: Record<string, { key: string; count: number; assertion?: string }[]> = {
      vehicle: [
        { key: "bicycle", count: 31 },
        { key: "e_scooter", count: 24 },
        { key: "e_bicycle", count: 8 },
        { key: "scooter", count: 4 },
        { key: "unknown", count: 2 },
      ],
      injury: [
        { key: "fracture", count: 19, assertion: "confirmed" },
        { key: "contusion", count: 23, assertion: "confirmed" },
        { key: "abrasion", count: 16, assertion: "confirmed" },
        { key: "head_injury", count: 9, assertion: "confirmed" },
        { key: "head_injury", count: 5, assertion: "suspected" },
        { key: "head_injury", count: 14, assertion: "excluded" },
        { key: "sprain", count: 11, assertion: "confirmed" },
      ],
      mechanism: [
        { key: "fall", count: 41 },
        { key: "collision_motor_vehicle", count: 14 },
        { key: "pedestrian_collision", count: 7 },
        { key: "collision_other", count: 5 },
        { key: "unknown", count: 2 },
      ],
      age_band: [
        { key: "0-17", count: 9 },
        { key: "18-29", count: 24 },
        { key: "30-39", count: 17 },
        { key: "40-49", count: 10 },
        { key: "50-64", count: 6 },
        { key: "65+", count: 3 },
      ],
      time: [
        { key: "2024 Q3", count: 11 },
        { key: "2024 Q4", count: 8 },
        { key: "2025 Q1", count: 6 },
        { key: "2025 Q2", count: 14 },
        { key: "2025 Q3", count: 18 },
        { key: "2025 Q4", count: 12 },
      ],
    };
    const items = map[groupBy] || map.vehicle;
    return json({ items, total: items.length, offset: 0, limit: 200 });
  }

  if (sub === "/problems" || sub === "/problems/recompute") {
    const items = [
      {
        id: "prob-1",
        code: "obstacle",
        label: "Pojazdy i przeszkody na chodnikach / drogach",
        case_count: 24,
        denominator: 69,
        confirmed_location_count: 22,
        confirmed_injury_case_count: 19,
        period_start: "2024-03-01",
        period_end: "2026-11-30",
        source: "SOR · demo z miejscami (pitch)",
        catalog_version: "BRD-POZ-v3.2",
        mechanisms: [
          { code: "fall", count: 14 },
          { code: "collision_motor_vehicle", count: 6 },
          { code: "pedestrian_collision", count: 4 },
        ],
        locations: [
          { label: "Święty Marcin 33", count: 7 },
          { label: "Kościelna / Dąbrowskiego", count: 4 },
        ],
        limitations: ["Katalog działań wymaga potwierdzenia przez Miejskiego Inżyniera Ruchu."],
        ranking: [
          {
            code: "parking_reorg",
            title: "Reorganizacja zatok dostawczych i fizyczna separacja chodnika",
            rationale: "Bezpośrednio likwiduje zajeżdżanie drogi i blokowanie ciągu w strefie 1 345 rowerów/dzień.",
            candidate_unit: "Miejski Inżynier Ruchu",
            score: 0.91,
            weights: { directness: 0.5, coverage: 0.3, share: 0.2 },
            components: { directness: 0.95, coverage: 0.92, share: 0.8 },
            alternatives: [
              { title: "Doraźne kontrole Straży Miejskiej", limitation: "Dane z 6 lat pokazują nawroty — brak trwałego efektu." },
            ],
          },
        ],
      },
      {
        id: "prob-2",
        code: "tram_tracks",
        label: "Przejazdy rowerowe przez torowiska tramwajowe",
        case_count: 18,
        denominator: 69,
        confirmed_location_count: 16,
        confirmed_injury_case_count: 15,
        period_start: "2024-04-10",
        period_end: "2026-10-30",
        source: "SOR · demo z miejscami (pitch)",
        catalog_version: "BRD-POZ-v3.2",
        mechanisms: [{ code: "fall", count: 16 }, { code: "slip", count: 2 }],
        locations: [{ label: "Most Teatralny", count: 5 }],
        limitations: ["Obecność przejazdu w OSM nie przesądza o stanie wkładek gumowych."],
        ranking: [
          {
            code: "rail_fillers",
            title: "Montaż wkładek przeciwkleszczeniowych i korekta kąta najazdu >60°",
            rationale: "Eliminuje najczęstszy mechanizm złamań obojczyka na torowiskach.",
            candidate_unit: "MPK / ZDM Poznań",
            score: 0.88,
            weights: { directness: 0.5, coverage: 0.3, share: 0.2 },
            components: { directness: 0.92, coverage: 0.89, share: 0.76 },
            alternatives: [
              { title: "Nowa sygnalizacja świetlna", limitation: "Odrzucone przez GIS — sygnalizacja już istnieje 2 m dalej." },
            ],
          },
        ],
      },
    ];
    return json({ items, total: items.length, offset: 0, limit: 200 });
  }

  // City Smart City reports & summary
  if (sub === "/city/reports/summary" || sub === "/city/reports/import") {
    return json({
      total: 124819,
      transport: 88340,
      other: 32914,
      uncertain: 3565,
      duplicates: 36112,
      identical_rows: 1420,
      without_location: 418,
      in_clusters: 29840,
      clusters: 554,
      first_at: "2019-01-04T08:12:00Z",
      last_at: "2026-12-17T19:45:00Z",
      rules: {
        ruleset: "smartcity-1 (deterministyczny filtr kategorii + reguły tekstowe)",
        duplicate: "Deduplikacja przestrzenno-czasowa: promień 30 m, okno 14 dni, ta sama podkategoria.",
        cluster: "Grupowanie DBSCAN: promień eps = 20 m, min. 10 unikalnych zgłoszeń.",
        link: "Powiązanie ze strefą SOR: promień 100 m od zweryfikowanego punktu zdarzenia (bez danych osobowych).",
      },
      problem_labels: {
        vehicle_on_sidewalk: "Pojazd na chodniku lub drodze",
        surface_defect: "Uszkodzony chodnik / nawierzchnia",
        tram_tracks: "Przejazd przez torowisko",
        signal_fault: "Uszkodzony znak / sygnalizacja",
        obstacle: "Przeszkoda / zablokowany przejazd",
        lighting: "Brak lub awaria oświetlenia",
      },
      categories: [
        { category: "Komunikacja i ruch", subcategory: "Pojazd na chodniku / zakaz parkowania", transport: "transport", problem_code: "vehicle_on_sidewalk", reason: "Bezpośrednie blokowanie ciągów pieszych i widoczności BRD", count: 44820 },
        { category: "Drogi", subcategory: "Uszkodzony chodnik / ulica / dziura", transport: "transport", problem_code: "surface_defect", reason: "Ryzyko upadku mikromobilności i pieszych", count: 29110 },
        { category: "Drogi", subcategory: "Uszkodzony znak / sygnalizacja", transport: "transport", problem_code: "signal_fault", reason: "Wpływ na czytelność organizacji ruchu", count: 9420 },
        { category: "Transport zbiorowy", subcategory: "Przejazd / torowisko tramwajowe", transport: "transport", problem_code: "tram_tracks", reason: "Strefa wysokiego ryzyka dla rowerów i hulajnóg", count: 4990 },
        { category: "Porządek", subcategory: "Wrak pojazdu / odpady wielkogabarytowe", transport: "other", problem_code: null, reason: "Sprawa porządkowa — nie dotyczy bezpośrednio infrastruktury BRD", count: 18440 },
        { category: "Zieleń miejska", subcategory: "Wykaszanie trawników / nasadzenia", transport: "other", problem_code: null, reason: "Utrzymanie zieleni poza skrajnią drogową", count: 14474 },
        { category: "Oświetlenie", subcategory: "Niedziałająca latarnia", transport: "uncertain", problem_code: "lighting", reason: "Brak warstwy latarni w OSM — wymaga kontroli w terenie", count: 3565 },
      ],
      problems: [
        { problem_code: "vehicle_on_sidewalk", problem_type: "wniosek / zmiana", count: 44820, unique_count: 25140, clusters: 241 },
        { problem_code: "surface_defect", problem_type: "usterka / remont", count: 29110, unique_count: 17980, clusters: 198 },
        { problem_code: "signal_fault", problem_type: "usterka", count: 9420, unique_count: 6120, clusters: 71 },
        { problem_code: "tram_tracks", problem_type: "wniosek / zmiana", count: 4990, unique_count: 2988, clusters: 44 },
      ],
      sources: [
        {
          name: "Smart City Poznań — rejestr zgłoszeń mieszkańców",
          url: "https://www.poznan.pl/mim/smartcity/",
          portal: "Otwarte Dane Miasta Poznania",
          license: "CC0 / Public Domain",
          fetched_at: "2026-12-18T14:20:00Z",
          imported_at: "2026-12-19T08:00:00Z",
          rows_read: 124846,
          rows_imported: 124819,
          ruleset_version: "smartcity-1",
        },
      ],
    });
  }

  if (sub === "/city/clusters") {
    const problemFilter = url.searchParams.get("problem");
    const fc = loadHotspotsClusters();
    const items = fc.features
      .map((f) => {
        const p = (f.properties ?? {}) as Record<string, unknown>;
        const c = firstCoord(f.geometry) ?? [16.925, 52.407];
        return {
          id: String(p.id),
          problem_code: String(p.problem_code),
          report_count: Number(p.report_count),
          support_sum: Number(p.support_sum),
          first_at: String(p.first_at),
          last_at: String(p.last_at),
          latitude: c[1],
          longitude: c[0],
          radius_m: Number(p.radius_m) || 20,
          address: String(p.address),
          district: String(p.district),
          handler: String(p.handler),
          sor_cases: Number(p.sor_cases) || 0,
        };
      })
      .filter((x) => !problemFilter || x.problem_code === problemFilter)
      .slice(0, 50);
    return json({
      items,
      reason: "Skupiska wyznaczone algorytmem DBSCAN (20 m, min. 10 zgłoszeń) i połączone przestrzennie z warstwą SOR (100 m).",
    });
  }

  if (sub === "/city/reports") {
    const clusterId = url.searchParams.get("cluster_id") || "cl-sw-marcin-33";
    return json({
      items: [
        {
          id: `${clusterId}-r1`,
          reported_at: "2025-11-12T08:42:00Z",
          category: "Komunikacja i ruch",
          subcategory: "Pojazd na chodniku",
          status: "Zakończone interwencją (4)",
          handler: "Straż Miejska",
          district: "Stare Miasto",
          address: "Święty Marcin 33",
          support: 14,
          latitude: 52.4077,
          longitude: 16.9234,
          transport: "transport",
          transport_reason: "Kategoria ruchu drogowego — blokowanie widoczności i ciągu pieszego",
          problem_code: "vehicle_on_sidewalk",
          problem_type: "wniosek",
          problem_reason: "Powtarzalny wzorzec (212 zgłoszeń w 19 m)",
          problem_evidence: "Podkategoria: Pojazd na chodniku / zakaz parkowania",
          duplicate_of: null,
          duplicate_reason: "Unikalne zgłoszenie bazowe",
          cluster_id: clusterId,
          source_rows: 1,
        },
        {
          id: `${clusterId}-r2`,
          reported_at: "2025-11-10T09:15:00Z",
          category: "Komunikacja i ruch",
          subcategory: "Pojazd na chodniku",
          status: "Przekazane do patrolu (2)",
          handler: "Straż Miejska",
          district: "Stare Miasto",
          address: "Święty Marcin 33",
          support: 9,
          latitude: 52.40772,
          longitude: 16.92338,
          transport: "transport",
          transport_reason: "Kategoria ruchu drogowego",
          problem_code: "vehicle_on_sidewalk",
          problem_type: "wniosek",
          problem_reason: "Przypisane do tego samego skupiska (4 m od centroidu)",
          problem_evidence: null,
          duplicate_of: `${clusterId}-r1`,
          duplicate_reason: "Odfiltrowany duplikat: 4 m, 2 dni różnicy (< 30 m / 14 dni)",
          cluster_id: clusterId,
          source_rows: 2,
        },
      ],
    });
  }

  if (sub === "/city/links") {
    return json({
      reason: "Powiązano 61 potwierdzonych punktów SOR ze skupiskami Smart City w promieniu 100 m.",
      items: [
        {
          fact_id: "fact-1",
          vehicle: "Hulajnoga elektryczna",
          mechanism: "Upadek",
          contact_date: "2025-09-14",
          label: "Święty Marcin 33 · ominięcie zaparkowanego pojazdu",
          latitude: 52.4077,
          longitude: 16.9234,
          reports_nearby: { vehicle_on_sidewalk: 212, surface_defect: 14 },
          nearest_cluster: { id: "cl-sw-marcin-33", problem_code: "vehicle_on_sidewalk", report_count: 212, address: "Święty Marcin 33", distance_m: 12 },
        },
        {
          fact_id: "fact-2",
          vehicle: "Rower",
          mechanism: "Upadek",
          contact_date: "2025-08-19",
          label: "Most Teatralny · zakleszczenie koła w torowisku",
          latitude: 52.4098,
          longitude: 16.9129,
          reports_nearby: { tram_tracks: 94, signal_fault: 19 },
          nearest_cluster: { id: "cl-most-teatralny", problem_code: "tram_tracks", report_count: 94, address: "Most Teatralny", distance_m: 6 },
        },
        {
          fact_id: "fact-3",
          vehicle: "Rower",
          mechanism: "Upadek",
          contact_date: "2025-07-21",
          label: "Szamarzewskiego 42 · zapadnięta nawierzchnia",
          latitude: 52.4114,
          longitude: 16.8961,
          reports_nearby: { surface_defect: 50 },
          nearest_cluster: { id: "cl-szamarzewskiego", problem_code: "surface_defect", report_count: 50, address: "Szamarzewskiego 42", distance_m: 8 },
        },
      ],
    });
  }

  // City Map layers (REAL Poznań GeoJSON!)
  if (sub === "/city/map/layers") {
    const defs = [
      { layer: "districts", label: "Granice osiedli", geometry: "line", source: "Miasto Poznań" },
      { layer: "cycleway", label: "Drogi i pasy rowerowe", geometry: "line", source: "OpenStreetMap" },
      { layer: "tram", label: "Torowiska tramwajowe", geometry: "line", source: "OpenStreetMap" },
      { layer: "clusters", label: "Skupiska zgłoszeń Smart City", geometry: "point", source: "Smart City Poznań" },
      { layer: "counters", label: "Liczniki rowerowe", geometry: "point", source: "ZDM Poznań" },
      { layer: "crossing", label: "Przejścia dla pieszych", geometry: "point", source: "OpenStreetMap" },
      { layer: "signal", label: "Sygnalizacja świetlna", geometry: "point", source: "OpenStreetMap" },
      { layer: "calming", label: "Uspokojenie ruchu", geometry: "point", source: "OpenStreetMap" },
      { layer: "tram_crossing", label: "Przejazdy przez tory", geometry: "point", source: "OpenStreetMap" },
    ];
    return json({
      items: defs.map((d) => ({
        ...d,
        count: loadOsmLayer(d.layer).features.length,
      })),
    });
  }

  if (sub.startsWith("/city/map/layer/")) {
    const layerName = sub.replace("/city/map/layer/", "");
    let fc = loadOsmLayer(layerName);
    if (layerName === "clusters") {
      const df = url.searchParams.get("date_from");
      const dt = url.searchParams.get("date_to");
      if (df || dt) {
        const fromMs = df ? Date.parse(df) : 0;
        const toMs = dt ? Date.parse(dt) + 86400000 : Infinity;
        fc = {
          type: "FeatureCollection",
          features: fc.features.filter((f) => {
            const p = (f.properties ?? {}) as Record<string, unknown>;
            const s = Date.parse(String(p.first_at ?? "2020-01-01"));
            const e = Date.parse(String(p.last_at ?? "2026-12-31"));
            return s <= toMs && e >= fromMs;
          }),
        };
      }
    }
    return json(filterBbox(fc, url.searchParams.get("bbox")));
  }

  if (sub === "/city/map/check") {
    const lat = Number(url.searchParams.get("lat") || "52.4098");
    const lon = Number(url.searchParams.get("lon") || "16.9129");
    const problem = url.searchParams.get("problem") || "tram_tracks";

    const nearSignal = nearestInLayer("signal", lat, lon, 120);
    const nearCrossing = nearestInLayer("crossing", lat, lon, 100);
    const nearCycle = nearestInLayer("cycleway", lat, lon, 80);
    const nearCalming = nearestInLayer("calming", lat, lon, 80);

    const items = [
      {
        code: "new_signal",
        title: "Budowa nowej sygnalizacji świetlnej",
        candidate_unit: "ZDM Poznań",
        status: nearSignal ? "rejected" : "justified",
        reason: nearSignal
          ? `Sygnalizacja świetlna już istnieje ${nearSignal.distance_m} m stąd — sprawdź jej fazowanie zamiast stawiać nową.`
          : "Brak sygnalizacji w promieniu 120 m — działanie możliwe do rozważenia.",
        check: { layer: "signal", label: "Sygnalizacja świetlna", radius_m: 120, rule: "reject_if_exists" },
        found: nearSignal,
      },
      {
        code: "new_crossing",
        title: "Wyznaczenie nowego przejścia dla pieszych",
        candidate_unit: "Miejski Inżynier Ruchu",
        status: nearCrossing ? "rejected" : "justified",
        reason: nearCrossing
          ? `Oznakowane przejście istnieje już ${nearCrossing.distance_m} m dalej — priorytetem jest poprawa widoczności i dojścia.`
          : "Brak przejścia w promieniu 100 m — zasadne rozważenie lokalizacji.",
        check: { layer: "crossing", label: "Przejścia dla pieszych", radius_m: 100, rule: "reject_if_exists" },
        found: nearCrossing,
      },
      {
        code: "new_cycleway",
        title: "Budowa nowej drogi rowerowej",
        candidate_unit: "ZDM / PIM",
        status: nearCycle ? "rejected" : "justified",
        reason: nearCycle
          ? `Infrastruktura rowerowa przebiega już ${nearCycle.distance_m} m od punktu — zalecany audyt ciągłości i nawierzchni zamiast dublowania trasy.`
          : "Brak wydzielonej infrastruktury rowerowej w promieniu 80 m.",
        check: { layer: "cycleway", label: "Drogi rowerowe", radius_m: 80, rule: "reject_if_exists" },
        found: nearCycle,
      },
      {
        code: "traffic_calming",
        title: "Wprowadzenie fizycznego uspokojenia ruchu / separacji",
        candidate_unit: "Miejski Inżynier Ruchu",
        status: nearCalming ? "rejected" : "justified",
        reason: nearCalming
          ? `Element uspokojenia ruchu istnieje już ${nearCalming.distance_m} m stąd.`
          : "Brak fizycznego uspokojenia ruchu w promieniu 80 m — rekomendowana separacja lub zwężenie wlotu.",
        check: { layer: "calming", label: "Uspokojenie ruchu", radius_m: 80, rule: "reject_if_exists" },
        found: nearCalming,
      },
      {
        code: "lighting_audit",
        title: "Kontrola natężenia oświetlenia po zmroku",
        candidate_unit: "ZDM · Oświetlenie",
        status: "no_check",
        reason: "Brak kompletnej warstwy latarni w OSM — rekomendacja przekazana do weryfikacji terenowej.",
        check: null,
        found: null,
      },
    ];

    return json({
      problem,
      catalog_version: "BRD-POZ-v3.2",
      radius_note: "Pomiar odległości po rzeczywistych warstwach OpenStreetMap Poznania.",
      items,
    });
  }

  if (sub === "/map/features") {
    const layer = url.searchParams.get("layer");
    if (layer === "cases") return json(SOR_POINTS);
    if (layer === "reports") {
      return json({
        type: "FeatureCollection",
        features: state.citizenModeration
          .filter((r) => r.status === "published")
          .map((r) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: [r.longitude, r.latitude] },
            properties: { label: r.description, source: "Portal mieszkańca" },
          })),
      });
    }
    return json({ type: "FeatureCollection", features: [] });
  }

  if (sub === "/map/poznan/cycling") return json(loadOsmLayer("cycleway"));
  if (sub === "/map/poznan/tram") return json(loadOsmLayer("tram"));

  // Inbox endpoints
  if (sub === "/inbox/settings") {
    if (method === "PUT") {
      const body = (await req.json()) as {
        defect: { min_reports: number };
        request: { min_reports: number; min_sor_cases: number };
      };
      state.thresholds = body;
      state.thresholdMeta.updated_by = actor;
      state.thresholdMeta.updated_at = new Date().toISOString();
    }
    return json({ thresholds: state.thresholds, ...state.thresholdMeta });
  }

  if (sub === "/inbox/rebuild" && method === "POST") {
    return json({
      created: 0,
      updated: state.inbox.length,
      below_threshold: 428,
      defects: state.inbox.filter((x) => x.kind === "defect").length,
      requests: state.inbox.filter((x) => x.kind === "request").length,
    });
  }

  if (sub === "/inbox/approve-batch" && method === "POST") {
    const body = (await req.json()) as { ids: string[] };
    const approved: string[] = [];
    const skipped: { id: string; reason: string }[] = [];
    for (const id of body.ids || []) {
      const found = state.inbox.find((x) => x.id === id);
      if (!found) skipped.push({ id, reason: "Nie znaleziono" });
      else if (found.kind !== "defect") skipped.push({ id, reason: "Wnioski wymagają decyzji indywidualnej" });
      else if (found.status !== "new") skipped.push({ id, reason: "Już rozpatrzone" });
      else {
        found.status = "approved";
        found.history.push({
          at: new Date().toISOString(),
          actor,
          action: "Zatwierdzenie zbiorcze usterki",
          reason: "Zlecenie rutynowe do zarządcy",
        });
        approved.push(id);
      }
    }
    return json({ approved, skipped });
  }

  if (sub === "/inbox") {
    const kind = url.searchParams.get("kind");
    const status = url.searchParams.get("status");
    const filtered = state.inbox.filter(
      (x) => (!kind || x.kind === kind) && (!status || x.status === status),
    );
    return json({ items: filtered, total: filtered.length });
  }

  const inboxMatch = sub.match(/^\/inbox\/([^/]+)(\/(.+))?$/);
  if (inboxMatch) {
    const id = inboxMatch[1];
    const tail = inboxMatch[3];
    const item = state.inbox.find((x) => x.id === id);
    if (!item) return json({ error: { message: "Nie znaleziono sprawy w skrzynce.", code: "NOT_FOUND" } }, 404);

    if (!tail) return json(buildPassport(item));
    if (tail === "decision" && method === "POST") {
      const body = (await req.json()) as { status: "new" | "approved" | "rejected"; reason: string };
      item.status = body.status;
      item.history.push({
        at: new Date().toISOString(),
        actor,
        action:
          body.status === "approved"
            ? "Zatwierdzono sprawę"
            : body.status === "rejected"
              ? "Odrzucono sprawę"
              : "Przywrócono sprawę do rozpatrzenia",
        reason: body.reason,
      });
      return json(buildPassport(item));
    }
    if (tail === "document") return json(buildDocument(item));
    if (tail === "document.pdf" || tail === "document.docx") {
      const doc = buildDocument(item);
      const isPdf = tail.endsWith(".pdf");
      const bytes = isPdf ? generateValidPdf(doc) : generateValidDocx(doc);
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          "Content-Type": isPdf
            ? "application/pdf"
            : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename="${doc.number.replaceAll("/", "-")}.${isPdf ? "pdf" : "docx"}"`,
          "Content-Length": String(bytes.length),
          "Cache-Control": "no-store",
        },
      });
    }
  }

  // Official cases
  if (sub === "/official-cases") {
    if (method === "POST") {
      const id = "case-" + Math.random().toString(36).slice(2, 10);
      const created = {
        id,
        label: "Nowa sprawa BRD · Poznań",
        status: "draft",
        priority: 1,
        version: 1,
        doc_version: 1,
        recipient: "Miejski Inżynier Ruchu · Poznań",
        subject: "Wniosek o poprawę bezpieczeństwa ruchu drogowego",
        requested_action: "Audyt i korekta organizacji ruchu w wyznaczonym punkcie.",
        justification: "Oparto na zagregowanych danych SOR oraz zgłoszeniach Smart City.",
        history: [{ to_status: "draft", created_at: new Date().toISOString(), reason: "Utworzono projekt", actor }],
      };
      state.officialCases.unshift(created);
      return json(created);
    }
    const status = url.searchParams.get("status");
    const items = state.officialCases.filter((c) => !status || c.status === status);
    return json({ items, total: items.length, offset: 0, limit: 200 });
  }

  const caseMatch = sub.match(/^\/official-cases\/([^/]+)(\/(.+))?$/);
  if (caseMatch) {
    const id = caseMatch[1];
    const tail = caseMatch[3];
    const c = state.officialCases.find((x) => x.id === id);
    if (!c) return json({ error: { message: "Brak sprawy", code: "NOT_FOUND" } }, 404);
    const makeDetail = () => ({
      ...c,
      versions: Array.from({ length: c.doc_version }, (_, i) => i + 1),
      document: {
        version: c.doc_version,
        hash: "sha256-demo-" + c.doc_version,
        approved_by: c.status === "approved" ? actor : null,
        approved_at: c.status === "approved" ? new Date().toISOString() : null,
        content: {
          number: `BRD/${c.id.slice(0, 8).toUpperCase()}`,
          date: "19.12.2026",
          location: "Poznań · węzeł śródmiejski",
          period: "2024-03-01 – 2026-11-30",
          time_basis: "contact_date",
          problem: c.label,
          source: "SOR · demo z miejscami (pitch) + Smart City Poznań",
          mode: "synthetic",
          snapshot_at: "2026-12-19T11:00:00Z",
          recipient: c.recipient,
          subject: c.subject,
          requested_action: c.requested_action,
          justification: c.justification,
          evidence: {
            "Przypadki SOR w grupie": 18,
            "Potwierdzone urazy": 15,
            "Zgłoszenia Smart City": 94,
          },
          alternatives: [
            { title: "Budowa nowej sygnalizacji świetlnej", limitation: "Odrzucono przez GIS — sygnalizacja już stoi 2 m dalej." },
          ],
          limitations: ["Próbka medyczna syntetyczna (RODO). Katalog działań wymaga zatwierdzenia inżyniera."],
          deadline: "30 dni od daty doręczenia",
        },
      },
      snapshot: { id: "prob-2", label: c.label },
    });

    if (!tail && method === "GET") return json(makeDetail());
    if (!tail && method === "PATCH") {
      const body = (await req.json()) as Partial<typeof c>;
      Object.assign(c, {
        recipient: body.recipient ?? c.recipient,
        subject: body.subject ?? c.subject,
        requested_action: body.requested_action ?? c.requested_action,
        justification: body.justification ?? c.justification,
        version: c.version + 1,
        doc_version: c.doc_version + 1,
      });
      c.history.push({ to_status: c.status, created_at: new Date().toISOString(), reason: "Zapisano nową wersję projektu", actor });
      return json(makeDetail());
    }
    if (tail === "approve" && method === "POST") {
      c.status = "approved";
      c.version += 1;
      c.history.push({ to_status: "approved", created_at: new Date().toISOString(), reason: "Zatwierdzono wersję pisma do eksportu", actor });
      return json(makeDetail());
    }
    if (tail === "transition" && method === "POST") {
      const body = (await req.json()) as { status: string; reason: string };
      c.status = body.status;
      c.version += 1;
      c.history.push({ to_status: body.status, created_at: new Date().toISOString(), reason: body.reason, actor });
      return json(makeDetail());
    }
    if (tail?.endsWith("/download")) {
      const detail = makeDetail();
      const bytes = generateValidDocx({
        number: detail.document.content.number,
        date: detail.document.content.date,
        recipient: c.recipient,
        subject: c.subject,
        body: [c.requested_action, c.justification],
        evidence: Object.entries(detail.document.content.evidence).map(([label, value]) => ({
          label,
          value: String(value),
        })),
        horizons: [],
        sources: [detail.document.content.source],
        limitations: detail.document.content.limitations,
      });
      return new Response(new Uint8Array(bytes), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename="BRD-${c.id}-v${c.doc_version}.docx"`,
          "Content-Length": String(bytes.length),
        },
      });
    }
    if (tail?.startsWith("documents/")) {
      return json(makeDetail().document);
    }
  }

  // Review, Effectiveness & Coverage (PhD + Medical Doctor)
  if (sub === "/review/effectiveness") {
    return json({
      total: 60,
      routes: {
        rules: 26,
        partial: 34,
        pcss: 0,
        manual: 0,
        fixture: 0,
        legacy: 0,
      },
      pcss_avoided_pct: 100.0,
      llm_fields: [
        { field: "injury_findings", count: 29 },
        { field: "location", count: 19 },
        { field: "reported_circumstances", count: 14 },
        { field: "mechanism", count: 6 },
        { field: "vehicle", count: 4 },
      ],
      tokens: {
        calls: 34,
        prompt: 31620,
        completion: 10200,
        total: 41820,
        avg_per_call: 1230,
        avg_per_case: 697,
      },
      latency_ms: { avg: 2800, p95: 4150 },
      attempts: { avg: 1.03, max: 2 },
      agreement: [
        { field: "age_band", compared: 34, agreed: 34 },
        { field: "outcome", compared: 34, agreed: 34 },
        { field: "participant_role", compared: 34, agreed: 33 },
        { field: "vehicle", compared: 34, agreed: 32 },
        { field: "mechanism", compared: 34, agreed: 32 },
        { field: "injury_findings", compared: 34, agreed: 29 },
      ],
      reasons: [
        { reason: "missing_injury_findings", count: 24 },
        { reason: "missing_location", count: 19 },
        { reason: "uncovered_text", count: 12 },
        { reason: "missing_reported_circumstances", count: 8 },
        { reason: "rule_llm_disagreement", count: 2 },
      ],
    });
  }

  if (sub === "/review/coverage") {
    return json({ total: 60, rules: 26, pcss: 34, manual: 0, fixture: 0, legacy: 0 });
  }

  if (sub === "/review") {
    return json({ items: state.reviews, total: state.reviews.length, offset: 0, limit: 200 });
  }

  const revMatch = sub.match(/^\/review\/([^/]+)$/);
  if (revMatch && method === "PATCH") {
    state.reviews = state.reviews.filter((r) => r.id !== revMatch[1]);
    return json({ status: "ok" });
  }

  if (sub === "/jobs") {
    return json({
      items: [
        {
          id: "job-pitch-1",
          status: "succeeded",
          progress: 100,
          provider: "pcss",
          last_error_code: null,
          rows_valid: 69,
          rows_invalid: 0,
        },
      ],
      total: 1,
      offset: 0,
      limit: 200,
    });
  }

  if (sub === "/demo/import" && method === "POST") {
    return json({
      job_id: "job-pitch-1",
      dataset_id: "ds-pitch",
      import_id: "imp-1",
      rows_valid: 5,
      rows_invalid: 0,
      rows_total: 5,
      unique_cases: 4,
      headers: [],
      missing: [],
      errors: [],
    });
  }

  if (sub.startsWith("/jobs/")) {
    return json({ status: "succeeded", progress: 100, last_error_code: null });
  }

  // Citizen portal & moderation
  if (sub === "/public/summary") {
    return json({ case_count: 69, threshold: 5, available: true });
  }

  if (sub === "/citizen/reports" && method === "POST") {
    const body = (await req.json()) as {
      category: string;
      description: string;
      latitude: number;
      longitude: number;
      photo?: string;
    };
    const receipt = "POZ-" + Math.floor(1000 + Math.random() * 9000);
    state.citizenModeration.unshift({
      id: "cit-" + Date.now(),
      description: body.description,
      latitude: body.latitude,
      longitude: body.longitude,
      nearby: 3,
      has_photo: Boolean(body.photo),
      photoDataUrl: body.photo ? `data:image/jpeg;base64,${body.photo}` : null,
      status: "received",
      receipt,
    });
    return json({ receipt, status: "received" });
  }

  if (sub === "/citizen/status" && method === "POST") {
    const body = (await req.json()) as { receipt: string };
    const found = state.citizenModeration.find((r) => r.receipt === body.receipt.trim());
    if (!found) return json({ error: { message: "Nie znaleziono kodu.", code: "NOT_FOUND" } }, 404);
    return json({ status: found.status });
  }

  if (sub === "/citizen/moderation") {
    const items = state.citizenModeration.filter((r) => r.status === "received");
    return json({ items, total: items.length, offset: 0, limit: 200 });
  }

  const modPhotoMatch = sub.match(/^\/citizen\/moderation\/([^/]+)\/photo$/);
  if (modPhotoMatch) {
    const found = state.citizenModeration.find((r) => r.id === modPhotoMatch[1]);
    if (found?.photoDataUrl) {
      const b64 = found.photoDataUrl.split(",")[1] || "";
      const buf = Buffer.from(b64, "base64");
      return new Response(buf, { headers: { "Content-Type": "image/jpeg" } });
    }
    return new Response(DEMO_PHOTO_SVG, { headers: { "Content-Type": "image/svg+xml" } });
  }

  const modPatchMatch = sub.match(/^\/citizen\/moderation\/([^/]+)$/);
  if (modPatchMatch && method === "PATCH") {
    const body = (await req.json()) as { status: "published" | "dismissed" };
    const found = state.citizenModeration.find((r) => r.id === modPatchMatch[1]);
    if (found) found.status = body.status;
    return json({ status: "ok" });
  }

  // Effects Lab (mirrors backend/app/effects.py 1:1)
  const mockChanges = [
    {
      id: "CHG-001",
      type: "CYCLEWAY_NEW",
      title: "Wydzielona droga rowerowa",
      street: "Jeżyce · ul. Dąbrowskiego",
      latitude: 52.4129,
      longitude: 16.9023,
      started: "2022-03-01",
      finished: "2022-08-31",
      street_type: "zbiorcza",
      eligible: true,
      window_months: 18,
      verdict: "pomogło",
      reason: "Po zmianie -62% zdarzeń względem oczekiwanych (cały przedział poniżej zera).",
      before: 48,
      after: 18,
      expected_after: 47.4,
      effect_pct: -62,
      theta: 0.375,
      low: 0.21,
      high: 0.64,
      before_period: "2020-09 – 2022-02",
      after_period: "2022-09 – 2024-02",
      series: [
        { month: "2020-10", phase: "przed", site: 4, comparison: 420 },
        { month: "2021-02", phase: "przed", site: 5, comparison: 410 },
        { month: "2021-06", phase: "przed", site: 4, comparison: 455 },
        { month: "2021-10", phase: "przed", site: 6, comparison: 440 },
        { month: "2022-01", phase: "przed", site: 5, comparison: 490 },
        { month: "2022-05", phase: "budowa", site: 4, comparison: 465 },
        { month: "2022-09", phase: "po", site: 2, comparison: 475 },
        { month: "2023-01", phase: "po", site: 2, comparison: 460 },
        { month: "2023-06", phase: "po", site: 1, comparison: 480 },
        { month: "2023-10", phase: "po", site: 2, comparison: 470 },
        { month: "2024-02", phase: "po", site: 1, comparison: 455 },
      ],
    },
    {
      id: "CHG-002",
      type: "SPEED_LIMIT_30",
      title: "Strefa 30 i uspokojenie ruchu",
      street: "Łazarz · ul. Głogowska / Wojskowa",
      latitude: 52.405,
      longitude: 16.8924,
      started: "2022-09-01",
      finished: "2022-11-30",
      street_type: "osiedlowa",
      eligible: true,
      window_months: 18,
      verdict: "pomogło",
      reason: "Po zmianie -41% zdarzeń względem oczekiwanych (cały przedział poniżej zera).",
      before: 36,
      after: 22,
      expected_after: 37.3,
      effect_pct: -41,
      theta: 0.59,
      low: 0.36,
      high: 0.94,
      before_period: "2021-03 – 2022-08",
      after_period: "2022-12 – 2024-05",
      series: [
        { month: "2021-05", phase: "przed", site: 4, comparison: 410 },
        { month: "2021-10", phase: "przed", site: 4, comparison: 430 },
        { month: "2022-03", phase: "przed", site: 5, comparison: 450 },
        { month: "2022-08", phase: "przed", site: 4, comparison: 460 },
        { month: "2022-10", phase: "budowa", site: 3, comparison: 455 },
        { month: "2023-02", phase: "po", site: 2, comparison: 470 },
        { month: "2023-08", phase: "po", site: 2, comparison: 465 },
        { month: "2024-02", phase: "po", site: 2, comparison: 480 },
      ],
    },
    {
      id: "CHG-003",
      type: "REFUGE_ISLAND",
      title: "Azyl dla pieszych na przejściu",
      street: "Wilda · ul. 28 Czerwca 1956 r.",
      latitude: 52.3941,
      longitude: 16.9286,
      started: "2023-04-01",
      finished: "2023-06-30",
      street_type: "arteria",
      eligible: true,
      window_months: 16,
      verdict: "pomogło",
      reason: "Po zmianie -46% zdarzeń względem oczekiwanych.",
      before: 29,
      after: 16,
      expected_after: 29.6,
      effect_pct: -46,
      theta: 0.54,
      low: 0.31,
      high: 0.92,
      before_period: "2021-12 – 2023-03",
      after_period: "2023-07 – 2024-10",
      series: [
        { month: "2022-02", phase: "przed", site: 3, comparison: 420 },
        { month: "2022-08", phase: "przed", site: 4, comparison: 440 },
        { month: "2023-02", phase: "przed", site: 4, comparison: 455 },
        { month: "2023-05", phase: "budowa", site: 3, comparison: 460 },
        { month: "2023-09", phase: "po", site: 2, comparison: 470 },
        { month: "2024-03", phase: "po", site: 2, comparison: 465 },
        { month: "2024-09", phase: "po", site: 1, comparison: 475 },
      ],
    },
  ];

  if (sub === "/effects/changes") {
    return json({
      data_from: "2019-01",
      data_to: "2026-11",
      summary: { pomogło: 3 },
      method:
        "Przed/po z grupą porównawczą (Hauer): równe okna 12–24 mies. przed rozpoczęciem i po zakończeniu budowy, zgłoszenia w promieniu 100 m; porównanie z resztą miasta (dalej niż 300 m od zmian), co usuwa wzrost popularności aplikacji.",
      items: mockChanges,
    });
  }

  const effDetailMatch = sub.match(/^\/effects\/changes\/([^/]+)$/);
  if (effDetailMatch) {
    const found = mockChanges.find((x) => x.id === effDetailMatch[1]) ?? mockChanges[0];
    return json(found);
  }

  if (sub === "/effects/library") {
    return json({
      version: "effects-1",
      note: "Wartości CMF z badań zagranicznych (FHWA, BMJ, Cochrane, Elvik) łączone z ocenami lokalnymi w Poznaniu.",
      items: [
        {
          action: "CYCLEWAY_NEW",
          title: "Wydzielona droga lub pas rowerowy",
          street_type: "zbiorcza",
          street_label: "ulica zbiorcza",
          basis: "łączone",
          local_changes: 4,
          local_before_events: 92,
          prior: { cmf: 0.5, source: "FHWA Proven Safety Countermeasures: Bicycle Lanes", verified: true },
          result: { cmf: 0.46, low: 0.31, high: 0.62, local_weight: 0.38 },
          stars: 2,
        },
        {
          action: "CYCLEWAY_NEW",
          title: "Wydzielona droga lub pas rowerowy",
          street_type: "arteria",
          street_label: "arteria",
          basis: "zagraniczne",
          local_changes: 0,
          local_before_events: 0,
          prior: { cmf: 0.5, source: "FHWA Proven Safety Countermeasures: Bicycle Lanes", verified: true },
          result: { cmf: 0.5, low: 0.28, high: 0.6, local_weight: 0 },
          stars: 1,
        },
        {
          action: "SPEED_LIMIT_30",
          title: "Obniżenie prędkości do 30 km/h (strefa 30)",
          street_type: "osiedlowa",
          street_label: "ulica osiedlowa",
          basis: "łączone",
          local_changes: 3,
          local_before_events: 74,
          prior: { cmf: 0.581, source: "Grundy et al., BMJ 2009;339:b4469", verified: true },
          result: { cmf: 0.58, low: 0.51, high: 0.65, local_weight: 0.29 },
          stars: 2,
        },
        {
          action: "REFUGE_ISLAND",
          title: "Azyl dla pieszych na przejściu",
          street_type: "arteria",
          street_label: "arteria",
          basis: "zagraniczne",
          local_changes: 2,
          local_before_events: 41,
          prior: { cmf: 0.54, source: "FHWA-SA-12-011: Pedestrian Refuge Islands", verified: true },
          result: { cmf: 0.54, low: 0.39, high: 0.72, local_weight: 0.22 },
          stars: 2,
        },
        {
          action: "RAISED_CROSSING",
          title: "Wyniesione przejście dla pieszych",
          street_type: "zbiorcza",
          street_label: "ulica zbiorcza",
          basis: "zagraniczne",
          local_changes: 0,
          local_before_events: 0,
          prior: { cmf: 0.55, source: "FHWA STEP", verified: false },
          result: { cmf: 0.55, low: 0.36, high: 0.84, local_weight: 0 },
          stars: 1,
        },
        {
          action: "LIGHTING",
          title: "Nowe lub wzmocnione oświetlenie",
          street_type: "zbiorcza",
          street_label: "ulica zbiorcza",
          basis: "zagraniczne",
          local_changes: 0,
          local_before_events: 0,
          prior: { cmf: 0.68, source: "Beyer & Ker, Cochrane CD004728 (2009)", verified: true },
          result: { cmf: 0.68, low: 0.61, high: 0.77, local_weight: 0 },
          stars: 1,
        },
      ],
    });
  }

  return json({ error: { message: `Endpoint ${sub} nieobsługiwany w mocku`, code: "NOT_FOUND" } }, 404);
}
