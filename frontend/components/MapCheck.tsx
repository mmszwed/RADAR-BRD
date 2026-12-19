"use client";

export type CheckItem = {
  code: string;
  title: string;
  candidate_unit: string;
  status: "justified" | "rejected" | "no_check";
  reason: string;
  check: {
    layer: string;
    label: string;
    radius_m: number;
    rule: string;
  } | null;
  found: { name: string; distance_m: number } | null;
};
export type CheckResult = {
  problem: string;
  catalog_version: string;
  radius_note: string;
  items: CheckItem[];
};
export type CheckState = {
  title: string;
  loading: boolean;
  error: string;
  result: CheckResult | null;
};

const statusLabel: Record<CheckItem["status"], string> = {
  justified: "zasadne",
  rejected: "odrzucone",
  no_check: "bez sprawdzenia",
};
const statusColor: Record<CheckItem["status"], string> = {
  justified: "#1a7f37",
  rejected: "#b42318",
  no_check: "#6b6f76",
};

export default function MapCheck({
  check,
  onClose,
}: {
  check: CheckState;
  onClose: () => void;
}) {
  const result = check.result;
  return (
    <section className="panel" aria-label="Sprawdzenie infrastruktury">
      <div className="split">
        <h3>Sprawdzenie infrastruktury w promieniu z katalogu</h3>
        <button onClick={onClose}>Zamknij</button>
      </div>
      <p>{check.title}</p>
      {check.loading && <p role="status">Sprawdzanie…</p>}
      {check.error && <p role="alert">{check.error}</p>}
      {result && (
        <>
          <ul>
            {result.items.map((item) => (
              <li
                key={item.code}
                style={{ opacity: item.status === "rejected" ? 0.5 : 1 }}
              >
                <strong>{item.title}</strong> · {item.candidate_unit} ·{" "}
                <span style={{ color: statusColor[item.status] }}>
                  {statusLabel[item.status]}
                </span>
                <p>{item.reason}</p>
                {item.found && (
                  <p>
                    najbliższy obiekt: {item.found.name},{" "}
                    {Math.round(item.found.distance_m)} m
                  </p>
                )}
              </li>
            ))}
          </ul>
          <p style={{ fontSize: 12 }}>
            {result.radius_note} · katalog {result.catalog_version}
          </p>
        </>
      )}
    </section>
  );
}
