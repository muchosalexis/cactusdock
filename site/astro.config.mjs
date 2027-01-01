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
          await sharp(assets + 'desert.webp')
            .resize({ width: 1024 })
            .webp({ quality: 79 })
            .toFile('public/media/small.webp');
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
