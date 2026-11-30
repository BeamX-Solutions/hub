import 'server-only';
import { siteUrl } from './config';
import { sendMail } from './email';
import { TOKEN_DAYS, issueToken, type User } from './users';

// Not a server action on purpose: it must only be called from code that has already checked permissions.

/** Emails a set-password link and returns it, so it can also be shared by hand (e.g. on WhatsApp). */
export async function sendInvite(user: User, invitedBy: string, purpose: 'invite' | 'reset' = 'invite'): Promise<string> {
  const token = await issueToken(user.id, purpose);
  const link = `${siteUrl}/set-password?token=${token}`;
  const where = user.kind === 'staff' ? 'the BeamX team workspace' : 'your BeamX client portal';
  await sendMail({
    to: user.email,
    subject: purpose === 'invite' ? `${invitedBy} invited you to Relay` : 'Reset your Relay password',
    heading: `Hi ${user.name.split(' ')[0]},`,
    lines: purpose === 'invite'
      ? [`${invitedBy} has given you access to Relay, ${where}.`, `Choose a password to get started. This link works once and expires in ${TOKEN_DAYS.invite} days.`]
      : [`${invitedBy} sent you a link to choose a new Relay password. It works once and expires in ${TOKEN_DAYS.reset * 24} hours.`],
    action: { label: purpose === 'invite' ? 'Set up my account' : 'Choose a new password', path: `/set-password?token=${token}` },
  });
  return link;
}

