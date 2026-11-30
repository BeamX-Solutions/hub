import type { Client } from '@/lib/clients';

export function ClientFields({ client }: { client?: Client }) {
  return (
    <>
      <div className="field">
        <label htmlFor="name">Client name</label>
        <input id="name" name="name" required maxLength={80} defaultValue={client?.name} placeholder="e.g. Velvet Palm" />
      </div>
      <div className="fields2">
        <div className="field">
          <label htmlFor="contact_name">Main contact</label>
          <input id="contact_name" name="contact_name" maxLength={80} defaultValue={client?.contact_name ?? ''} />
        </div>
        <div className="field">
          <label htmlFor="contact_email">Contact email</label>
          <input id="contact_email" name="contact_email" type="email" defaultValue={client?.contact_email ?? ''} />
        </div>
      </div>
      <div className="fields2">
        <div className="field">
          <label htmlFor="phone">Phone / WhatsApp</label>
          <input id="phone" name="phone" maxLength={40} defaultValue={client?.phone ?? ''} />
        </div>
        <div className="field">
          <label htmlFor="website">Website</label>
          <input id="website" name="website" defaultValue={client?.website ?? ''} placeholder="example.com" />
        </div>
      </div>
      <div className="field">
        <label htmlFor="notes">Internal notes</label>
        <textarea id="notes" name="notes" rows={4} defaultValue={client?.notes ?? ''} placeholder="Contract terms, billing, how they like to be contacted… Never shown to the client." />
      </div>
    </>
  );
}
