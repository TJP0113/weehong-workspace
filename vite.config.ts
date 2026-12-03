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
  build: {
    // the Firestore SDK alone is ~800 kB (200 kB gzipped); everything else stays well under this
    chunkSizeWarningLimit: 850,
    rollupOptions: {
      output: {
        // libraries in their own files: they rarely change, so after a deploy phones keep them cached
        // and only download the system's own (small) files again
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          // storage and messaging are loaded on first use (uploading a file, turning on push), so they get files of their own
          if (id.includes('/@firebase/storage') || id.includes('/firebase/storage')) return 'firebase-storage';
          if (id.includes('/@firebase/messaging') || id.includes('/@firebase/installations') || id.includes('/firebase/messaging')) return 'firebase-messaging';
          if (id.includes('/firebase/') || id.includes('/@firebase/')) return 'firebase';
          if (/\/(react|react-dom|react-router|react-router-dom|scheduler|@remix-run)\//.test(id)) return 'react';
          return undefined;
        },
      },
    },
  },
});
