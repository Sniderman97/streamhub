/**
 * Builds StreamHub for Windows: a single StreamHub.exe in dist-desktop/.
 *
 *   npm run desktop
 *
 * The exe is a small Windows program (desktop/src, C#) that shows the hub in a window using
 * WebView2, the Edge engine that is part of Windows. The web app, Microsoft's WebView2
 * libraries and the icon are all packed inside it, so one file is all there is to share.
 *
 *   --skip-web       reuse the existing dist/ instead of rebuilding the web app
 *   --version=1.2.3  build as this version instead of the one in package.json
 *   --out=<folder>   where to put StreamHub.exe
 */
import { build, main } from './pipeline.mjs';

const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

await main(() =>
  build({
    skipWeb: process.argv.includes('--skip-web'),
    version: option('version'),
    out: option('out'),
  }),
);
