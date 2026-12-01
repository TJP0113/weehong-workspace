import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/* Every build gets its own id. The page checks /version.json now and then; when the id there is
   different from its own, a new version has been deployed and the page offers a refresh. */
const BUILD_ID = Date.now().toString(36);

const versionFile = (): Plugin => ({
  name: 'version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID, builtAt: new Date().toISOString() }) });
  },
});

export default defineConfig({
  plugins: [react(), versionFile()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  build: { chunkSizeWarningLimit: 1500 },
});
