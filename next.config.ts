import type { NextConfig } from 'next'

const config: NextConfig = {
  output: 'export',
  outputFileTracingRoot: process.cwd(),
  devIndicators: false,
  images: { unoptimized: true },
  poweredByHeader: false,
}
export default config
