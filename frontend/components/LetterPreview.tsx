"use client";

import { ArrowUpRight, Copy, MapPin, Send } from "lucide-react";
import type { InboxDoc } from "./Inbox";
import { useToast } from "./ui/ToastProvider";

export function LetterPreview({ doc }: { doc: InboxDoc }) {
  const toast = useToast();
  const contact = doc.recipient_contact;
  const actions = doc.requested_actions ?? [];
  const evidence = doc.evidence.slice(0, 3);

  async function copyAddress(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Skopiowano adres e-Doręczeń");
    } catch {
      toast.error("Nie udało się skopiować adresu", "Zaznacz i skopiuj go ręcznie.");
    }
  }

  return (
    <article className="letterPreview" aria-label="Podgląd pisma">
      <header className="letterHeading">
        <p className="letterKicker">RADAR BRD · Pismo do jednostki miejskiej</p>
        <h2>{doc.subject}</h2>
        <p className="letterReference mono">{doc.number} · Poznań, {doc.date}</p>
      </header>

      <section className="letterRecipient" aria-label="Adresat i kontakt">
        <div>
          <p className="letterKicker"><Send size={14} /> Adresat pisma</p>
          <strong>{doc.recipient || "Do ustalenia"}</strong>
          {contact?.office && <p>{contact.office}</p>}
          {contact?.address && <p><MapPin size={14} /> {contact.address}</p>}
        </div>
        {contact ? (
          <div className="letterChannels">
            {contact.delivery_address && (
              <div>
                <span>Adres e-Doręczeń</span>
                <div className="letterDelivery">
                  <code>{contact.delivery_address}</code>
                  <button
                    className="v2Btn" type="button" aria-label="Kopiuj adres e-Doręczeń"
                    onClick={() => void copyAddress(contact.delivery_address!)}
                  >
                    <Copy size={14} />
                  </button>
                </div>
              </div>
            )}
            {contact.email && <small>E-mail do kontaktu <strong>{contact.email}</strong></small>}
            <a href={contact.url} target="_blank" rel="noreferrer">Oficjalne informacje o kontakcie <ArrowUpRight size={14} /></a>
          </div>
        ) : <p>Sprawdź dane kontaktowe jednostki przed przekazaniem.</p>}
      </section>

      {actions.length > 0 && (
        <section className="letterSection">
          <h3>Wnioskujemy o</h3>
          <ol className="letterActions">{actions.map((action) => <li key={action}>{action}</li>)}</ol>
        </section>
      )}

      {doc.requested_reply && (
        <section className="letterReply">
          <h3>Prosimy o odpowiedź</h3>
          <p>{doc.requested_reply}</p>
        </section>
      )}

      <section className="letterSection">
        <h3>Uzasadnienie</h3>
        {evidence.length > 0 && (
          <dl className="letterEvidence">{evidence.map((entry) => (
            <div key={entry.label}><dt>{entry.label}</dt><dd>{entry.value}</dd></div>
          ))}</dl>
        )}
        {doc.body.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      </section>

      <details className="letterAppendix">
        <summary>Dane uzupełniające i źródła</summary>
        <dl className="letterEvidence">{doc.evidence.slice(3).map((entry) => (
          <div key={entry.label}><dt>{entry.label}</dt><dd>{entry.value}</dd></div>
        ))}</dl>
        {doc.sources.map((source) => <p key={source}>{source}</p>)}
        {doc.limitations.map((limitation) => <p key={limitation}>{limitation}</p>)}
      </details>
    </article>
  );
}
