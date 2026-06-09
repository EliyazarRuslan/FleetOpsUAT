import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  allowedDevOrigins: ['127.0.0.1', '10.10.0.71', '10.10.0.80', '10.10.0.88', '10.10.0.93', '10.10.0.95', '10.10.0.179', '10.10.0.198', '10.10.0.213', '192.168.0.14', '192.168.65.75'],
  turbopack: {
    root: path.resolve(__dirname),
  },
  serverExternalPackages: ['mssql'],
};

export default nextConfig;
