import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Pin the project root. Otherwise a package-lock.json in a parent folder makes Next treat that folder as the root.
  outputFileTracingRoot: fileURLToPath(new URL('.', import.meta.url)),
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    }];
  },
};
export default nextConfig;
