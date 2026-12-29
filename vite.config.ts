import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * YouTube's public channel feeds and channel pages don't send CORS headers, so the
 * browser can't read them directly. The dev/preview server forwards these two paths.
 * Nothing else is proxied.
 */
const proxy = {
  // /api/youtube/feed?playlist_id=…  ->  https://www.youtube.com/feeds/videos.xml?playlist_id=…
  '/api/youtube/feed': {
    target: 'https://www.youtube.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/youtube\/feed/, '/feeds/videos.xml'),
  },
  // /api/youtube/handle/Netflix  ->  https://www.youtube.com/@Netflix  (used to look up a channel id)
  '/api/youtube/handle': {
    target: 'https://www.youtube.com',
    changeOrigin: true,
    headers: { 'accept-language': 'en-US' },
    rewrite: (path: string) => path.replace(/^\/api\/youtube\/handle\//, '/@'),
  },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { port: 5173, proxy },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
