import { defineConfig } from 'astro/config';
import sharp from 'sharp';
import { cpSync, mkdirSync } from 'node:fs';

const assets = '../panel/web/public/';
export default defineConfig({
  site: 'https://muchosalexis.github.io',
  base: '/cactusdock/',
  integrations: [
    {
      name: 'project-assets',
      hooks: {
        async 'astro:config:setup'() {
          mkdirSync('public/media', { recursive: true });
          // Keep the panel's 4% horizontal focal point when trimming the temple side.
          const desert = sharp(assets + 'desert.webp');
          const { width, height } = await desert.metadata();
          const cropWidth = Math.round(height * 1.35);
          await desert
            .extract({ left: Math.round((width - cropWidth) * 0.04), top: 0, width: cropWidth, height })
            .resize({ width: 960 })
            .webp({ quality: 79 })
            .toFile('public/media/fennecs.webp');
          cpSync('../docs/assets', 'public/media', { recursive: true });
          for (const file of [
            'desert.webp',
            'space.woff2',
            'space-license.txt',
            'favicon.svg',
            'cactusdock-1024.png',
          ])
            cpSync(assets + file, 'public/media/' + file);
        },
      },
    },
  ],
});
