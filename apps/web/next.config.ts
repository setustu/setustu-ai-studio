import type { NextConfig } from 'next'

// STUDIO_EXPORT=1: masaüstü paketi için statik dışa aktarım (out/); sunucu bu dosyaları aynı kökenden sunar.
const exporting = process.env.STUDIO_EXPORT === '1'

const config: NextConfig = {
  ...(exporting ? { output: 'export' as const, images: { unoptimized: true }, distDir: '.next-export' } : {}),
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
