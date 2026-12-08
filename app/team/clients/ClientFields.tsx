import { ClientLogo } from '@/components/ClientLogo';
import type { Client } from '@/lib/clients';
import { LOGO_ACCEPT } from '@/lib/logos';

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
        <label htmlFor="logo">Logo (optional)</label>
        <div className="logo-field">
          {client?.logo_path && <ClientLogo client={client} size={48} />}
          <div className="file-field">
            <input id="logo" name="logo" type="file" accept={LOGO_ACCEPT} />
            <span className="hint">PNG, JPG or WebP, up to 1 MB. A square image works best.{client?.logo_path ? ' Choosing a file replaces the current logo.' : ''}</span>
            {client?.logo_path && <label className="check small"><input type="checkbox" name="removeLogo" /> Remove the logo</label>}
          </div>
        </div>
      </div>
      <div className="field">
        <label htmlFor="notes">Internal notes</label>
        <textarea id="notes" name="notes" rows={4} defaultValue={client?.notes ?? ''} placeholder="Contract terms, billing, how they like to be contacted… Never shown to the client." />
      </div>
    </>
  );
}
