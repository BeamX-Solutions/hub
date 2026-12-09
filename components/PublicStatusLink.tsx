import { ActionForm, CopyLink, SubmitButton } from '@/components/forms';
import type { FormState } from '@/lib/forms';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

/**
 * The public status page switch: off, or on with a link to share. "New link" replaces the link, so anyone holding the
 * old one loses access. Used on the team's client page and the client admin's portal Status page.
 * One form whatever the state (the buttons send op=on|off), so its message still shows after the switch flips.
 */
export function PublicStatusLink({ url, action, clientId, audience }: {
  url: string | null; action: Action; clientId?: number; audience: 'team' | 'client';
}) {
  const their = audience === 'team' ? 'their' : 'your';
  return (
    <ActionForm action={action} reset={false} className="stack">
      {clientId != null && <input type="hidden" name="clientId" value={clientId} />}
      {url ? (
        <>
          <p className="small muted" style={{ margin: 0 }}>
            Anyone with this link can see {their} sites&rsquo; names and whether they&rsquo;re online, with 90 days of history.
            Addresses, error details and everything else in Hub stay private.
          </p>
          <CopyLink url={url} />
          <div className="row">
            <a href={url} target="_blank" rel="noreferrer noopener" className="btn btn--ghost btn--sm">Open</a>
            <SubmitButton className="btn btn--ghost btn--sm" name="op" value="on" pending="Saving…" confirm="Make a new link? The old one stops working.">New link</SubmitButton>
            <SubmitButton className="btn btn--ghost btn--sm" name="op" value="off" pending="Saving…" confirm="Turn off the public page? The link stops working.">Turn off</SubmitButton>
          </div>
          <p className="small faint" style={{ margin: 0 }}>A new link stops the old one working.</p>
        </>
      ) : (
        <>
          <p className="small muted" style={{ margin: 0 }}>
            Off. Turn it on to get a link {audience === 'team' ? 'the client' : 'you'} can share with {their} own customers.
            It shows only site names and whether they&rsquo;re online.
          </p>
          <div><SubmitButton className="btn btn--sm" name="op" value="on" pending="Saving…">Turn on public page</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}
