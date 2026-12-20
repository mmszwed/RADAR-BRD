"use client";

import { useState } from "react";
import { ChevronDown, Clock3, FileText, MapPin, Send } from "lucide-react";
import type { Api } from "./api";

const labels = {
  awaiting_recipient: "Czekamy na adresata",
  awaiting_us: "Adresat czeka na nas",
  closed: "Zamknięte",
};

export type Dispatch = {
  item_id: string;
  number: string;
  recipient: string;
  subject: string;
  horizons: { horizon: string; items: string[] }[];
  sent_on: string;
  reference: string;
  status: keyof typeof labels;
  note: string;
  updated_at: string;
  version: number;
};

export const warsawDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" });
const polishDate = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeZone: "Europe/Warsaw" });

function elapsed(since: string, until: string) {
  const days = Math.max(0, Math.round((Date.parse(until) - Date.parse(since)) / 86400000));
  return days === 0 ? "poniżej 1 dnia" : days === 1 ? "1 dzień" : `${days} dni`;
}

const demoUnits = {
  ZDM: "Zarząd Dróg Miejskich w Poznaniu",
  ZTM: "Zarząd Transportu Miejskiego w Poznaniu",
};

type DemoDispatch = {
  number: string;
  subject: string;
  unit: keyof typeof demoUnits;
  place: string;
  sentDaysAgo: number | null;
  background: string;
  actions: string[];
  next: string;
};

export const demoDispatches: DemoDispatch[] = [
  {
    number: "DEMO-ZDM-01",
    subject: "Naprawa nawierzchni drogi rowerowej",
    unit: "ZDM",
    place: "ul. Grunwaldzka · rejon ul. Matejki",
    sentDaysAgo: 7,
    background: "W scenariuszu rowerzyści zgłaszają zapadnięcie nawierzchni i omijają je przy krawędzi drogi rowerowej.",
    actions: [
      "Obejrzeć i pomierzyć uszkodzenie. Ocenić, czy miejsce trzeba oznakować do czasu naprawy.",
      "Wskazać zakres naprawy i przekazać przewidywany termin robót.",
    ],
    next: "ZDM ma potwierdzić, czy miejsce wymaga doraźnego zabezpieczenia, i podać termin naprawy.",
  },
  {
    number: "DEMO-ZTM-02",
    subject: "Przywrócenie wolnego dojścia do przystanku",
    unit: "ZTM",
    place: "Palmiarnia · ul. Matejki",
    sentDaysAgo: 3,
    background: "W przykładzie przeszkoda na dojściu do wiaty utrudnia przejazd osobie korzystającej z wózka.",
    actions: [
      "Sprawdzić ciąg pieszy od chodnika do miejsca wsiadania oraz zmierzyć najwęższe przejście.",
      "Ustalić zarządcę przeszkody i wskazać, kto zwolni przejście oraz w jakim terminie.",
    ],
    next: "ZTM ma potwierdzić, kto odpowiada za dojście i kiedy można zwolnić przejście.",
  },
  {
    number: "DEMO-ZDM-03",
    subject: "Poprawa widoczności na przejściu dla pieszych",
    unit: "ZDM",
    place: "ul. Wawrzyniaka · przy ul. Jackowskiego",
    sentDaysAgo: null,
    background: "Scenariusz pokazuje przejście, przy którym stojące auta mogą zasłaniać pieszych zbliżających się do jezdni.",
    actions: [
      "Sprawdzić widoczność z obu kierunków i zaznaczyć miejsca, z których kierowca widzi pieszego z opóźnieniem.",
      "Wskazać, czy wystarczy poprawa oznakowania i egzekwowanie postoju, czy potrzebny jest projekt zmiany organizacji ruchu.",
    ],
    next: "Sprawdzamy szkic z lokalizacją przejścia i potwierdzamy adresata. Potem możemy przekazać pismo.",
  },
  {
    number: "DEMO-ZTM-04",
    subject: "Sprawdzenie oznakowania przystanku",
    unit: "ZTM",
    place: "Rondo Kaponiera · przystanek tramwajowy",
    sentDaysAgo: null,
    background: "W scenariuszu pasażerowie mają trudność z odczytaniem kierunku linii na dojściu do peronu.",
    actions: [
      "Sprawdzić czytelność tablic z poziomu dojścia i peronu, także po zmroku.",
      "Wskazać tablicę do poprawy i podać termin aktualizacji oznakowania.",
    ],
    next: "Uzupełniamy numer peronu i kierunek linii przed wysłaniem pisma do ZTM.",
  },
];

function DemoDispatches() {
  const [expanded, setExpanded] = useState<string | null>(null);
  const today = Date.parse(warsawDate.format(new Date()));
  const groups = [
    { sent: true, title: "Wysłane", hint: "Czekamy na odpowiedź jednostki", icon: Send },
    { sent: false, title: "Do wysłania", hint: "Następny krok należy do nas", icon: FileText },
  ];

  return (
    <section className="demoDispatches" aria-label="Przykłady demonstracyjne">
      <header className="demoDispatchIntro">
        <h3>Przykłady demonstracyjne</h3>
        <span className="v2Tag">DANE FIKCYJNE</span>
      </header>
      {groups.map(({ sent, title, hint, icon: Icon }) => {
        const items = demoDispatches.filter((item) => (item.sentDaysAgo !== null) === sent);
        return (
          <section className="demoDispatchGroup" data-status={sent ? "sent" : "pending"} key={title}>
            <header className="demoDispatchGroupHeader">
              <Icon size={16} aria-hidden="true" />
              <div><h4>{title} <span>{items.length}</span></h4><p>{hint}</p></div>
            </header>
            <ul className="dispatchList">
              {items.map((item) => {
                const open = expanded === item.number;
                const sentOn = item.sentDaysAgo === null ? null : new Date(today - item.sentDaysAgo * 86400000);
                return (
                  <li key={item.number} className="demoDispatchCard">
                    <button
                      type="button" className="dispatchSummary" aria-expanded={open}
                      aria-controls={`details-${item.number}`}
                      onClick={() => setExpanded(open ? null : item.number)}
                    >
                      <span>
                        <small className="demoDispatchReference">{item.unit} · {item.number}</small>
                        <strong>{item.subject}</strong>
                        <small className="demoDispatchPlace"><MapPin size={12} /> {item.place}</small>
                      </span>
                      <span className="dispatchMeta">
                        <span className="demoDispatchBadge">
                          {sentOn ? "Wysłane · oczekuje na odpowiedź" : "Do wysłania · po naszej stronie"}
                        </span>
                        {sentOn && <small><Clock3 size={13} /> {item.sentDaysAgo} dni od przekazania</small>}
                      </span>
                      <ChevronDown size={16} className={open ? "inboxChevronOpen" : ""} />
                    </button>
                    <div id={`details-${item.number}`} hidden={!open}>
                      {open && (
                        <div className="dispatchDetails demoDispatchDetails">
                          <dl className="dispatchFacts">
                            <div><dt>Adresat</dt><dd>{demoUnits[item.unit]}</dd></div>
                            <div><dt>Przekazanie w scenariuszu</dt><dd>{sentOn ? polishDate.format(sentOn) : "Pismo czeka na przekazanie."}</dd></div>
                          </dl>
                          <p>{item.background}</p>
                          <h3>O co prosimy adresata</h3>
                          <ol>{item.actions.map((action) => <li key={action}>{action}</li>)}</ol>
                          <div className="demoDispatchNext"><strong>Następny krok</strong><p>{item.next}</p></div>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </section>
  );
}

function DispatchDetails({
  item, writable, api, onChange, onOpen,
}: {
  item: Dispatch; writable: boolean; api: Api; onChange: (item: Dispatch) => void; onOpen: () => void;
}) {
  const [status, setStatus] = useState(item.status);
  const [note, setNote] = useState(item.note);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save() {
    setSaving(true);
    setError("");
    try {
      onChange(await api<Dispatch>(`/inbox/${item.item_id}/dispatch`, "PATCH", {
        status, note, expected_version: item.version,
      }));
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nie udało się zapisać statusu.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="dispatchDetails">
      <dl className="dispatchFacts">
        <div><dt>Data przekazania</dt><dd>{polishDate.format(new Date(item.sent_on))}</dd></div>
        <div><dt>Ostatnia aktualizacja</dt><dd>{polishDate.format(new Date(item.updated_at))}</dd></div>
        {item.reference && <div><dt>Sygnatura lub potwierdzenie</dt><dd>{item.reference}</dd></div>}
      </dl>
      <h3>O co prosimy adresata</h3>
      {item.horizons.some((group) => group.items.length) ? item.horizons.map((group) =>
        group.items.length > 0 && (
          <div key={group.horizon}>
            <strong>{group.horizon}</strong>
            <ul>{group.items.map((text, idx) => <li key={idx}>{text}</li>)}</ul>
          </div>
        ),
      ) : <p>Szczegółowe uzasadnienie znajduje się w piśmie.</p>}
      <button className="v2Btn" type="button" onClick={onOpen}><FileText size={14} /> Otwórz pismo A4</button>
      {writable ? (
        <form className="dispatchForm" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label>Stan korespondencji
            <select value={status} onChange={(e) => { setStatus(e.target.value as Dispatch["status"]); setSaved(false); }}>
              {Object.entries(labels).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
          </label>
          <label>Ostatnia odpowiedź lub następny krok
            <textarea rows={3} maxLength={1000} value={note} onChange={(e) => { setNote(e.target.value); setSaved(false); }} />
          </label>
          <button type="submit" className="v2Btn v2BtnSolid" disabled={saving || (status === item.status && note === item.note)}>
            Zapisz status
          </button>
          {saved && <p role="status">Zapisano status korespondencji.</p>}
          {error && <p role="alert">{error}</p>}
        </form>
      ) : item.note && <p>{item.note}</p>}
    </div>
  );
}

export function DispatchRegister({
  items, showDemo, loading, error, writable, api, onChange, onOpen,
}: {
  items: Dispatch[];
  showDemo: boolean;
  loading: boolean;
  error: string;
  writable: boolean;
  api: Api;
  onChange: (item: Dispatch) => void;
  onOpen: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <section className="dispatchRegister">
      <header>
        <h2>Wysłane wnioski</h2>
        <p>Rejestr pism przekazanych do jednostek miejskich. Datę przekazania i odpowiedzi odnotowuje urzędnik.</p>
      </header>
      {showDemo && <DemoDispatches />}
      {showDemo && <h3 className="dispatchRealTitle">Rejestr przekazań</h3>}
      {error ? <p role="alert">{error}</p> : loading ? (
        <p role="status">Wczytywanie rejestru…</p>
      ) : items.length === 0 ? (
        <p>Brak wysłanych wniosków. Po przekazaniu zaakceptowanego pisma otwórz zakładkę „Pismo A4” i odnotuj przekazanie.</p>
      ) : (
        <ul className="dispatchList">
          {items.map((item) => {
            const open = expanded === item.item_id;
            const until = item.status === "closed" ? warsawDate.format(new Date(item.updated_at)) : warsawDate.format(new Date());
            return (
              <li key={item.item_id}>
                <button type="button" className="dispatchSummary" aria-expanded={open} onClick={() => setExpanded(open ? null : item.item_id)}>
                  <span><strong>{item.subject}</strong><small>{item.recipient} · {item.number}</small></span>
                  <span className="dispatchMeta">
                    <span className="v2Tag">{labels[item.status]}</span>
                    <small><Clock3 size={13} /> {elapsed(item.sent_on, until)} od przekazania</small>
                  </span>
                  <ChevronDown size={16} className={open ? "inboxChevronOpen" : ""} />
                </button>
                {open && <DispatchDetails item={item} writable={writable} api={api} onChange={onChange} onOpen={() => onOpen(item.item_id)} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
