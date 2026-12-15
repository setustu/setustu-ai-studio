import type { NextConfig } from 'next'

const config: NextConfig = {
  transpilePackages: ['@setustu/shared'],
  turbopack: {
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'] },
    },
  },
}

export default config
