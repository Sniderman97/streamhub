/**
 * Tests for the desktop app's own code (desktop/src): what it will fetch, open and install.
 *
 *   npm run desktop:test
 *
 * They run against the real classes, compiled into a small console program, with local
 * stand-ins for GitHub and for the browser. No window opens and nothing leaves this PC.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkPlatform, compile, desktop, main, obj, run, step } from './pipeline.mjs';

await main(() => {
  checkPlatform();

  // A stand-in "new version": any real program file with a high version number will do.
  step('Compiling the tests');
  const fakeSource = join(obj, 'FakeUpdate.g.cs');
  const fakeUpdate = join(obj, 'FakeUpdate.exe');
  writeFileSync(
    fakeSource,
    '[assembly: System.Reflection.AssemblyFileVersion("9.9.9.0")]\ninternal static class FakeUpdate { private static void Main() { } }\n',
  );
  compile('fake-update', ['/target:exe', `/out:"${fakeUpdate}"`, `"${fakeSource}"`]);

  // Everything except the window itself, which needs WebView2 and a screen.
  const tests = join(obj, 'Tests.exe');
  compile('tests', [
    '/target:exe',
    '/platform:x64',
    '/warn:4',
    '/codepage:65001',
    `/out:"${tests}"`,
    ...['System', 'System.Core', 'System.Net.Http', 'System.Web.Extensions'].map((name) => `/r:${name}.dll`),
    ...['Support.cs', 'HubContent.cs', 'GoogleSignIn.cs', 'Updater.cs'].map((file) => `"${join(desktop, 'src', file)}"`),
    `"${join(desktop, 'tests', 'Tests.cs')}"`,
  ]);

  step('Running the tests');
  run(tests, [fakeUpdate]);
});
