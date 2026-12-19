export type List<T> = {
  items: T[];
  total: number;
  offset: number;
  limit: number;
};
export type Dataset = { id: string; name: string; mode: "real" | "synthetic" };
export type Summary = {
  dataset_quality: {
    imported_cases: number;
    approved_cases: number;
    review_cases: number;
    rejected_cases: number;
  };
  case_count: number;
  confirmed_injury_case_count: number;
  confirmed_location_count: number;
  unknown_location_count: number;
  unknown_age_count: number;
  unknown_event_date_count: number;
  period_start: string | null;
  period_end: string | null;
  limitations: string[];
  top_problem: {
    label: string;
    case_count: number;
    denominator: number;
  } | null;
};
export type Action = {
  title: string;
  rationale: string;
  candidate_unit: string;
  code: string;
  score: number;
  weights: Record<string, number>;
  components: Record<string, number>;
  alternatives: { title: string; limitation: string }[];
};
export type Problem = {
  id: string;
  label: string;
  code: string;
  case_count: number;
  denominator: number;
  confirmed_location_count: number;
  confirmed_injury_case_count: number;
  period_start: string;
  period_end: string;
  ranking: Action[];
  limitations: string[];
  source: string;
  catalog_version: string;
  mechanisms: { code: string; count: number }[];
  locations: { label: string; count: number }[];
};
export type CaseRow = {
  id: string;
  label: string;
  status: string;
  priority: number;
  version: number;
  doc_version: number;
};
export type Fields = {
  recipient: string;
  subject: string;
  requested_action: string;
  justification: string;
};
export type Letter = Fields & {
  number: string;
  date: string;
  location: string;
  period: string;
  time_basis: string;
  problem: string;
  source: string;
  mode: string;
  snapshot_at: string;
  evidence: Record<string, number>;
  alternatives: Action["alternatives"];
  limitations: string[];
  deadline: string;
};
export type Doc = {
  version: number;
  hash: string;
  content: Letter;
  approved_by: string | null;
  approved_at: string | null;
};
export type CaseDetail = CaseRow & {
  document: Doc;
  snapshot: Problem;
  versions: number[];
  history: {
    to_status: string;
    created_at: string;
    reason: string;
    actor: string;
  }[];
};
export type Coverage = {
  total: number;
  rules: number;
  manual: number;
  fixture: number;
  pcss: number;
  legacy: number;
};
export type Review = {
  route: "fixture" | "rules" | "manual" | "pcss" | null;
  ruleset_version: string | null;
  llm_reasons: string[] | null;
  proposal: Record<string, unknown> | null;
  id: string;
  case_id: string;
  result: Record<string, unknown>;
  errors: string[];
  version: number;
  notes: { source_ref: string; text: string }[];
};
export type Filters = {
  date_from: string;
  date_to: string;
  vehicle: string;
  district: string;
  problem: string;
  mechanism: string;
  age_band: string;
  time_basis: string;
};
export const initialFilters: Filters = {
  date_from: "",
  date_to: "",
  vehicle: "",
  district: "",
  problem: "",
  mechanism: "",
  age_band: "",
  time_basis: "contact_date",
};
export const labels: Record<string, string> = {
  bicycle: "Rower",
  e_bicycle: "Rower elektryczny",
  scooter: "Hulajnoga",
  e_scooter: "Hulajnoga elektryczna",
  other: "Inne",
  unknown: "Nieustalone",
  fall: "Upadek",
  collision_motor_vehicle: "Kolizja z pojazdem",
  collision_other: "Inna kolizja",
  pedestrian_collision: "Kolizja z pieszym",
  surface_defect: "Nierówności nawierzchni",
  tram_tracks: "Torowiska",
  vehicle_interaction: "Interakcje z pojazdami",
  slip: "Poślizg",
  loss_of_control: "Utrata panowania",
  obstacle: "Przeszkoda",
  draft: "Projekt",
  in_review: "Do zatwierdzenia",
  approved: "Zatwierdzono",
  exported: "Wyeksportowano",
  submitted: "Przekazano",
  in_progress: "W realizacji",
  resolved: "Zrealizowano",
  evaluated: "Oceniono",
  rejected: "Odrzucono",
  reopened: "Wznowiono",
  pending: "Oczekuje",
  running: "Przetwarzanie",
  succeeded: "Zakończono",
  retry: "Ponowienie",
  failed: "Błąd",
  confirmed: "Potwierdzone",
  excluded: "Wykluczone",
  suspected: "Podejrzenie",
  fracture: "Złamanie",
  dislocation: "Zwichnięcie",
  sprain: "Skręcenie",
  contusion: "Stłuczenie",
  abrasion: "Otarcie",
  wound: "Rana",
  head_injury: "Uraz głowy",
};
export const label = (s: string) => labels[s] ?? s;
export function queryString(id: string, f: Filters) {
  const q = new URLSearchParams({ dataset_id: id });
  Object.entries(f).forEach(([k, v]) => {
    if (v) q.set(k, v);
  });
  return "?" + q;
}
export async function request(
  token: string,
  path: string,
  init: RequestInit = {},
) {
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer " + token);
  if (init.body && typeof init.body === "string")
    headers.set("Content-Type", "application/json");
  const res = await fetch("/api/v1" + path, {
    ...init,
    headers,
    cache: "no-store",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw Error(
      (err.error?.message ?? "Błąd połączenia.") +
        " (" +
        (err.error?.code ?? res.status) +
        ")",
    );
  }
  return res;
}
export const client =
  (token: string) =>
  async <T>(path: string, method = "GET", body?: unknown): Promise<T> =>
    (
      await request(token, path, {
        method,
        body:
          body instanceof FormData
            ? body
            : body === undefined
              ? undefined
              : JSON.stringify(body),
      })
    ).json();
export type Api = ReturnType<typeof client>;
export type Run = (task: () => Promise<void>) => Promise<void>;
export const localTime = (s: string) =>
  new Date(s).toLocaleString("pl-PL", {
    timeZone: "Europe/Warsaw",
    dateStyle: "short",
    timeStyle: "short",
  });

export async function loadPages<T>(api: Api, path: string, count: number) {
  const limit = Math.min(200, count);
  const first = await api<List<T>>(path + "&limit=" + limit);
  const items = [...first.items];
  while (items.length < Math.min(first.total, count)) {
    const part = await api<List<T>>(
      path +
        "&limit=" +
        Math.min(200, count - items.length) +
        "&offset=" +
        items.length,
    );
    if (!part.items.length) break;
    items.push(...part.items);
  }
  return { ...first, items };
}
