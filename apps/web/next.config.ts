import type { NextConfig } from 'next'

const config: NextConfig = {
  transpilePackages: ['@setustu/shared'],
  // Geliştirme göstergesi kenar çubuğundaki Ayarlar'ın üstüne binmesin.
  devIndicators: { position: 'bottom-right' },
  turbopack: {
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'] },
    },
  },
}

export default config
