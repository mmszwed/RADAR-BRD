"use client";
import { useEffect, useState } from "react";
import { Megaphone } from "lucide-react";
import type { Api } from "./api";

type Summary = {
  total: number;
  transport: number;
  duplicates: number;
  clusters: number;
  first_at: string | null;
  last_at: string | null;
};
type Layer = { layer: string; label: string; count: number };
type Stats = {
  summary: Summary | null;
  defects: number | null;
  requests: number | null;
  layers: Layer[] | null;
};
type Tab = "reports" | "inbox" | "map";

const ok = <T,>(p: Promise<T>) => p.catch(() => null);

const num = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pl-PL");

const day = (s: string | null | undefined) => {
  if (!s) return "—";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" });
};

export function CityOverview({
  api,
  onOpen,
}: {
  api: Api;
  onOpen: (tab: Tab) => void;
}) {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      ok(api<Summary>("/city/reports/summary")),
      ok(api<{ total: number }>("/inbox?kind=defect&status=new")),
      ok(api<{ total: number }>("/inbox?kind=request&status=new")),
      ok(api<{ items: Layer[] }>("/city/map/layers")),
    ]).then(([summary, defects, requests, layers]) => {
      if (!active) return;
      setStats({
        summary,
        defects: defects?.total ?? null,
        requests: requests?.total ?? null,
        layers: layers?.items ?? null,
      });
    });
    return () => {
      active = false;
    };
  }, [api]);

  const s = stats?.summary;
  const show = (v: number | null | undefined) =>
    stats === null ? "…" : num(v);
  const layersSum = stats?.layers
    ? stats.layers
        .filter((l) => l.layer !== "clusters")
        .reduce((a, l) => a + l.count, 0)
    : null;

  const tiles: {
    name: string;
    value: string;
    sub: string;
    tab: Tab;
  }[] = [
    {
      name: "Zgłoszenia mieszkańców",
      value: show(s?.total),
      sub: `w tym transportowych: ${show(s?.transport)}`,
      tab: "reports",
    },
    {
      name: "Skupiska problemów",
      value: show(s?.clusters),
      sub: `duplikaty odfiltrowane: ${show(s?.duplicates)}`,
      tab: "map",
    },
    {
      name: "Usterki do decyzji",
      value: show(stats?.defects),
      sub: "",
      tab: "inbox",
    },
    {
      name: "Wnioski do decyzji",
      value: show(stats?.requests),
      sub: "",
      tab: "inbox",
    },
    {
      name: "Warstwy infrastruktury",
      value: stats === null ? "…" : num(layersSum),
      sub: "drogi rowerowe, przejścia, sygnalizacja…",
      tab: "map",
    },
  ];

  return (
    <section className="panel">
      <div className="sectionTitle">
        <Megaphone />
        <h2>Miasto w liczbach</h2>
      </div>
      <p>Publiczne dane Poznania połączone z przypadkami SOR</p>
      <div className="metrics">
        {tiles.map((t) => (
          <button
            type="button"
            className="metric"
            key={t.name}
            onClick={() => onOpen(t.tab)}
          >
            <span>{t.name}</span>
            <b>{t.value}</b>
            {t.sub && <small>{t.sub}</small>}
          </button>
        ))}
      </div>
      <p>
        <small>
          Dane: Smart City Poznań ({day(s?.first_at)}–{day(s?.last_at)}, pl-PL),
          OpenStreetMap, liczniki rowerowe Miasta Poznań
        </small>
      </p>
    </section>
  );
}
