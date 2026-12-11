import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Pin the project root. Otherwise a package-lock.json in a parent folder makes Next treat that folder as the root.
  outputFileTracingRoot: fileURLToPath(new URL('.', import.meta.url)),
  // Request attachments: up to 4 MB of files per message (lib/attachments.ts), under Vercel's 4.5 MB limit.
  // The invoice PDF (lib/invoice-pdf.ts) reads the logo from disk, so ship it with every server function.
  outputFileTracingIncludes: { '/**/*': ['./public/invoice-logo.jpg'] },
  experimental: { serverActions: { bodySizeLimit: '4.5mb' } },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    }, {
      // Vault pages: never kept in the browser's or any proxy's cache.
      source: '/team/vault/:path*',
      headers: [{ key: 'Cache-Control', value: 'no-store, max-age=0' }],
    }, {
      source: '/team/vault',
      headers: [{ key: 'Cache-Control', value: 'no-store, max-age=0' }],
    }];
  },
};
export default nextConfig;
