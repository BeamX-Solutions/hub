// A client's logo, or their initials on a colour picked from the name when there is no logo.

const TONES = ['#2563eb', '#0d9488', '#7c3aed', '#db2777', '#ea580c', '#16a34a', '#0891b2', '#9333ea'];

const initials = (name: string) => {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '?') + (words.length > 1 ? words[1][0] : words[0]?.[1] ?? '')).toUpperCase();
};

const tone = (name: string) => TONES[[...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % TONES.length];

export function ClientLogo({ client, size = 32 }: { client: { id: number; name: string; logo_path: string | null; logo_thumb?: string | null }; size?: number }) {
  if (client.logo_path) {
    // The small copy is part of the page, so it shows at once. Without one (older logos), load the full logo.
    const v = client.logo_path.split('/').pop()?.slice(0, 8);
    const src = client.logo_thumb?.startsWith('data:image/webp;base64,') ? client.logo_thumb : `/logos/${client.id}?v=${v}`;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size} height={size} className="client-logo" style={{ width: size, height: size }} />;
  }
  return (
    <span className="client-logo client-logo--initials" aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38), background: tone(client.name) }}>
      {initials(client.name)}
    </span>
  );
}
