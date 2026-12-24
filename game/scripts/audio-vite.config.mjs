// A second, quiet dev server for scripts/audio-test.mjs only: no file watching and no hot reload, so the page
// under test is not reloaded when other files in the project change during the minute-long run.
import { fileURLToPath } from 'node:url';
export default {
  root: fileURLToPath(new URL('..', import.meta.url)),
  base: './',
  cacheDir: 'node_modules/.vite-audio-test',
  server: { host: '127.0.0.1', port: 5587, strictPort: true, hmr: false, watch: null },
};
