import type { NextConfig } from 'next';

// A plain static site: there is no Moat server that keys could be sent to.
const config: NextConfig = { output: 'export', trailingSlash: true, turbopack: { root: __dirname } };
export default config;
