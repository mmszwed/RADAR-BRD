"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowUpRight, Check, ShieldCheck } from "lucide-react";
import {
  client,
  loadPages,
  queryString,
  initialFilters,
  type Dataset,
  type List,
  type Summary,
  type CaseRow,
  type Filters,
} from "../components/api";
import { StageSignals } from "../components/StageSignals";
import { InboxPanel, type InboxPassport } from "../components/Inbox";
import { StageLetter } from "../components/StageLetter";
import { Sources, type ImportResult } from "../components/Source";
import { useToast } from "../components/ui/ToastProvider";

const MapPanel = dynamic(() => import("../components/MapPanel"), {
  ssr: false,
  loading: () => (
    <div className="card" style={{ padding: 60, textAlign: "center", color: "var(--ink-muted)" }}>
      Wczytywanie mapy OpenStreetMap…
    </div>
  ),
});

const STAGES = [
  { id: "signals", num: "01", title: "Przegląd" },
  { id: "map", num: "02", title: "Mapa" },
  { id: "inbox", num: "03", title: "Skrzynka" },
  { id: "letter", num: "04", title: "Pismo" },
  { id: "clinical", num: "05", title: "Strefa SOR", clinical: true },
] as const;

type StageId = (typeof STAGES)[number]["id"];
type Session = { role: string; actor: string; demo: boolean; llm_mode: string };
type Breakdown = { key: string; count: number; assertion?: string };

export default function Dashboard() {
  const toast = useToast();

  const [stage, setStage] = useState<StageId>("signals");
  const [visited, setVisited] = useState<StageId[]>(["signals"]);
  const [token, setToken] = useState("demo-officer");
  const [session, setSession] = useState<Session | null>(null);

  const [ds, setDs] = useState("");
  const [sets, setSets] = useState<Dataset[]>([]);
  const [f, setF] = useState<Filters>(initialFilters);
  const [serial, setSerial] = useState(0);

  const [summary, setSummary] = useState<Summary | null>(null);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [inboxCounts, setInboxCounts] = useState({ defect: 4, request: 3 });

  const [group, setGroup] = useState("vehicle");
  const [breakdown, setBreakdown] = useState<Breakdown[]>([]);

  const [mapFocus, setMapFocus] = useState<{
    lat: number;
    lon: number;
    label: string;
    problem?: string;
  } | null>(null);
  const [inboxHint, setInboxHint] = useState<string | null>(null);
  const [activePassport, setActivePassport] = useState<InboxPassport | null>(null);

  const [busy, setBusy] = useState(false);
  const api = useMemo(() => client(token), [token]);
  const q = queryString(ds, f);
  const identity = useRef(0);
  const working = useRef(false);

  const writable = session?.role === "officer" || session?.role === "manager";
  const refresh = () => setSerial((s) => s + 1);

  function goToStage(next: StageId) {
    setStage(next);
    setVisited((v) => (v.includes(next) ? v : [...v, next]));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  useEffect(() => {
    const saved = sessionStorage.getItem("radar-role");
    if (saved?.startsWith("demo-")) setToken(saved);
    const savedDs = sessionStorage.getItem("radar-dataset");
    if (savedDs) setDs(savedDs);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<Session>("/session"),
      loadPages<Dataset>(api, "/datasets?", Infinity),
      api<{ total: number }>("/inbox?kind=defect").catch(() => ({ total: 0 })),
      api<{ total: number }>("/inbox?kind=request").catch(() => ({ total: 0 })),
    ])
      .then(([a, b, defC, reqC]) => {
        if (!active) return;
        setSession(a);
        setSets(b.items);
        setInboxCounts({ defect: defC.total, request: reqC.total });
        setDs((old) =>
          b.items.some((x) => x.id === old)
            ? old
            : (b.items.find((x) => x.name.includes("pitch"))?.id ??
              b.items[0]?.id ??
              ""),
        );
      })
      .catch((e) => active && toast.error("Błąd połączenia z API", e.message));
    return () => {
      active = false;
    };
  }, [api, toast]);

  useEffect(() => {
    if (ds) sessionStorage.setItem("radar-dataset", ds);
  }, [ds]);

  useEffect(() => {
    let active = true;
    if (!ds || !session) return;
    Promise.all([
      api<Summary>("/analytics/summary" + q),
      loadPages<CaseRow>(api, "/official-cases" + q, 50),
      api<List<Breakdown>>("/analytics/breakdown" + q + "&group_by=" + group),
    ])
      .then(([s, c, b]) => {
        if (!active) return;
        setSummary(s);
        setCases(c.items);
        setBreakdown(b.items);
      })
      .catch((e) => active && toast.error("Nie udało się wczytać danych", e.message));
    return () => {
      active = false;
    };
  }, [q, ds, api, session, serial, group, toast]);

  function switchRole(value: string) {
    identity.current++;
    setToken(value);
    if (value.startsWith("demo-")) sessionStorage.setItem("radar-role", value);
    toast.info(
      "Zmieniono uprawnienia",
      value === "demo-officer"
        ? "Urzędnik · tryb decyzyjny"
        : value === "demo-manager"
          ? "Kierownik · pełny dostęp"
          : "Analityk · strefa SOR",
    );
  }

  async function run(task: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await task();
    } catch (e) {
      toast.error("Błąd operacji", e instanceof Error ? e.message : "Błąd połączenia.");
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function imported(r: ImportResult) {
    const context = identity.current;
    toast.info("Przetwarzanie pliku SOR", `${r.rows_valid} poprawnych wierszy.`);
    const list = await loadPages<Dataset>(api, "/datasets?", Infinity);
    if (context !== identity.current) return;
    setSets(list.items);
    setDs(r.dataset_id);
    setF(initialFilters);
    while (context === identity.current) {
      const job = await api<{ status: string; progress: number; last_error_code: string }>(
        "/jobs/" + r.job_id,
      );
      if (context !== identity.current) return;
      if (job.status === "succeeded") {
        await api("/problems/recompute" + queryString(r.dataset_id, initialFilters), "POST");
        toast.success("Zbiór zaimportowany", "Dane zostały zaktualizowane.");
        refresh();
        return;
      }
      if (["failed", "cancelled"].includes(job.status))
        throw Error("Przetwarzanie przerwane: " + job.last_error_code);
      await new Promise((res) => setTimeout(res, 700));
    }
  }

  const demoImport = () =>
    run(async () => {
      await imported(await api<ImportResult>("/demo/import", "POST"));
    });

  const stageIndex = STAGES.findIndex((s) => s.id === stage);

  return (
    <div className="appShell">
      <header className="masthead">
        <div className="mastheadTop">
          <button
            type="button"
            className="brandMark"
            onClick={() => goToStage("signals")}
          >
            <span className="brandGlyph">RB</span>
            <div>
              <div className="brandName">RADAR BRD</div>
              <div className="brandMeta">POZNAŃ</div>
            </div>
          </button>

          <div className="contextCluster">
            <div className="contextSelectWrap">
              <ShieldCheck size={14} color="var(--cobalt)" />
              <select
                aria-label="Rola demonstracyjna"
                disabled={busy}
                value={token.startsWith("demo-") ? token : "demo-officer"}
                onChange={(e) => switchRole(e.target.value)}
              >
                <option value="demo-officer">Urzędnik</option>
                <option value="demo-analyst">Analityk</option>
                <option value="demo-manager">Kierownik</option>
              </select>
            </div>

            <Link
              href="/mieszkancy"
              className="btn btnSm"
              style={{ textDecoration: "none" }}
            >
              Portal mieszkańca <ArrowUpRight size={14} />
            </Link>
          </div>
        </div>

        <nav className="pipelineRailWrap" aria-label="Etapy pracy">
          <div className="pipelineRail">
            {STAGES.map((s, idx) => {
              const isActive = s.id === stage;
              const isDone = idx < stageIndex && visited.includes(s.id);
              const isClinical = "clinical" in s && s.clinical;
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`stageBtn ${isActive ? "stageActive" : ""} ${
                    isDone ? "stageDone" : ""
                  } ${isClinical ? "stageClinical" : ""}`}
                  aria-current={isActive ? "step" : undefined}
                  onClick={() => goToStage(s.id)}
                >
                  <span className="stageNum">
                    {isDone ? <Check size={13} /> : s.num}
                  </span>
                  <span className="stageTitle">
                    {s.title}
                    {s.id === "inbox" && (
                      <span className="stageCount">
                        {inboxCounts.request + inboxCounts.defect}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="stageCanvas" aria-busy={busy}>
        {stage === "signals" && (
          <StageSignals
            api={api}
            ds={ds}
            summary={summary}
            breakdown={breakdown}
            group={group}
            onGroupChange={setGroup}
            inboxCounts={inboxCounts}
            onGoToMap={(focus) => {
              if (focus) setMapFocus(focus);
              goToStage("map");
            }}
            onGoToInbox={() => goToStage("inbox")}
          />
        )}

        {stage === "map" && (
          <MapPanel
            api={api}
            q={q}
            initialFocus={mapFocus}
            onGoToInbox={(hint) => {
              if (hint) setInboxHint(hint);
              goToStage("inbox");
            }}
          />
        )}

        {stage === "inbox" && (
          <InboxPanel
            api={api}
            token={token}
            ds={ds || null}
            role={session?.role ?? "officer"}
            selectedId={activePassport?.id ?? null}
            initialHint={inboxHint}
            onCountsChange={setInboxCounts}
            onSelectPassport={(p) => setActivePassport(p)}
            onOpenLetter={(p) => {
              setActivePassport(p);
              goToStage("letter");
            }}
            onSwitchToOfficer={() => switchRole("demo-officer")}
          />
        )}

        {stage === "letter" && (
          <StageLetter
            api={api}
            token={token}
            run={run}
            writable={writable}
            activePassport={activePassport}
            officialCases={cases}
            onBackToInbox={() => goToStage("inbox")}
            onGoToClinical={() => goToStage("clinical")}
            onRefreshCases={refresh}
          />
        )}

        {stage === "clinical" && (
          <Sources
            key={token + ds}
            api={api}
            token={token}
            run={run}
            onImport={imported}
            onDemo={demoImport}
            ds={ds}
            sets={sets}
            onDatasetChange={(id) => {
              setDs(id);
              setF(initialFilters);
            }}
            summary={summary}
            real={!session?.demo}
            analyst={session?.role === "analyst" || session?.role === "manager"}
            updated={refresh}
            onSwitchToAnalyst={() => switchRole("demo-analyst")}
          />
        )}
      </main>
    </div>
  );
}
