/**
 * The steps that turn this project into StreamHub.exe. Used by build.mjs, release.mjs and
 * test.mjs; see those for the commands.
 *
 * Nothing needs installing: the C# compiler is the one that ships with Windows (.NET
 * Framework), and Microsoft's WebView2 SDK is fetched from nuget.org on the first build and
 * checked against a known checksum.
 */
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SDK = {
  version: '1.0.4402.50',
  sha256: 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b',
};

export const desktop = dirname(fileURLToPath(import.meta.url));
export const root = dirname(desktop);
export const obj = join(desktop, 'obj');

const windows = process.env.SystemRoot ?? 'C:\\Windows';
const csc = join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');

/** The public half of the release signing key. Committed, so every build checks updates against the same key. */
export const publicKeyFile = process.env.STREAMHUB_UPDATE_KEY_FILE ?? join(desktop, 'update-key.json');

/**
 * The private half: it signs releases, so it lives outside the project, in the publisher's
 * own user folder, and must never be committed or shared.
 */
export const privateKeyFile = process.env.STREAMHUB_SIGNING_KEY ?? join(homedir(), '.streamhub', 'release-signing-key.pem');

export const step = (text) => console.log(`\n> ${text}`);
export const run = (file, args, cwd = root) => execFileSync(file, args, { cwd, stdio: 'inherit' });
const quote = (path) => `"${path}"`;

export function packageInfo() {
  return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
}

/** "owner/name" of the GitHub repository that releases come from, or '' when none is set in package.json. */
export function updateRepository() {
  const { repository } = packageInfo();
  const text =
    process.env.STREAMHUB_UPDATE_REPOSITORY ?? // tests
    (typeof repository === 'string' ? repository : (repository?.url ?? ''));
  const match = /^(?:github:|(?:git\+)?https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(text.trim());
  return match ? `${match[1]}/${match[2]}` : '';
}

/** { modulus, exponent } in base64, or undefined before the first release has created a key. */
export function publicKey() {
  if (!existsSync(publicKeyFile)) return undefined;
  const { modulus, exponent } = JSON.parse(readFileSync(publicKeyFile, 'utf8'));
  const base64 = /^[A-Za-z0-9+/]+=*$/;
  if (!base64.test(modulus ?? '') || !base64.test(exponent ?? '')) throw new Error(`${publicKeyFile} isn't a valid key file.`);
  return { modulus, exponent };
}

/** The same two numbers, read out of a key object, for comparing and for writing the file above. */
export function keyNumbers(key) {
  const { n, e } = createPublicKey(key).export({ format: 'jwk' });
  const standard = (text) => Buffer.from(text, 'base64url').toString('base64');
  return { modulus: standard(n), exponent: standard(e) };
}

/** Every file under `dir`, as paths relative to it. */
function filesIn(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesIn(path, base) : [relative(base, path)];
  });
}

/** Compile C# with the compiler that ships with Windows. Options go through a file so paths with spaces are safe. */
export function compile(name, lines) {
  mkdirSync(obj, { recursive: true });
  const responseFile = join(obj, `${name}.rsp`);
  writeFileSync(responseFile, `\ufeff${lines.join('\n')}\n`);
  run(csc, ['/nologo', '/noconfig', `@${responseFile}`]);
}

export const sourceFiles = () => filesIn(join(desktop, 'src')).map((file) => join(desktop, 'src', file));

export function checkPlatform() {
  if (process.platform !== 'win32') throw new Error('The desktop app is Windows-only; run this on Windows.');
  if (!existsSync(csc)) throw new Error(`Couldn't find the C# compiler that ships with Windows at ${csc}.`);
}

async function restoreSdk() {
  const dir = join(desktop, 'packages', `Microsoft.Web.WebView2.${SDK.version}`);
  if (existsSync(join(dir, 'lib', 'net462', 'Microsoft.Web.WebView2.Core.dll'))) return dir;

  step(`Fetching Microsoft's WebView2 SDK ${SDK.version} from nuget.org`);
  const url = `https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${SDK.version}/microsoft.web.webview2.${SDK.version}.nupkg`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`nuget.org answered ${response.status} for the WebView2 SDK.`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (hash !== SDK.sha256) {
    throw new Error(`The WebView2 SDK download doesn't match its expected checksum, so it wasn't used.\n  expected ${SDK.sha256}\n  received ${hash}`);
  }

  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const archive = join(desktop, 'packages', `webview2-${SDK.version}.zip`);
  writeFileSync(archive, bytes);
  run(join(windows, 'System32', 'tar.exe'), ['-xf', archive, '-C', dir]); // a .nupkg is a zip
  rmSync(archive);
  return dir;
}

/**
 * Whether this build carries a Google client ID (VITE_GOOGLE_CLIENT_ID, usually from
 * .env.local), so the people it is shared with can sign in to YouTube without pasting one.
 * A value that isn't shaped like a client ID stops the build: a typo would ship a sign-in
 * button that can't work.
 */
async function builtInClientId() {
  const { loadEnv } = await import('vite');
  const id = (loadEnv('production', root, 'VITE_').VITE_GOOGLE_CLIENT_ID ?? '').trim();
  if (id && !/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(id)) {
    throw new Error("VITE_GOOGLE_CLIENT_ID isn't a Google OAuth client ID (they end in .apps.googleusercontent.com).");
  }
  return id !== '';
}

async function buildWeb() {
  step('Building the web app');
  const signIn = await builtInClientId();
  run(process.execPath, [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit']);
  run(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build']);
  console.log(
    signIn
      ? 'Google sign-in: client ID built in'
      : 'Google sign-in: no client ID built in (each person pastes their own in Settings)',
  );
}

function makeIcon() {
  step('Drawing the icon');
  const tool = join(obj, 'MakeIcon.exe');
  compile('icon', [
    '/target:exe',
    '/optimize+',
    '/codepage:65001',
    `/out:${quote(tool)}`,
    '/r:System.dll',
    '/r:System.Drawing.dll',
    quote(join(desktop, 'tools', 'MakeIcon.cs')),
  ]);
  const icon = join(obj, 'app.ico');
  run(tool, [icon, join(obj, 'icon-preview.png')]);
  return icon;
}

/** The licence notices that have to travel with the exe; the app shows them from Settings. */
function writeNotices(sdk) {
  const section = (title, file) => `${title}\n${'='.repeat(title.length)}\n\n${readFileSync(file, 'utf8').trim()}\n`;
  const file = join(obj, 'third-party-notices.txt');
  writeFileSync(
    file,
    [
      'StreamHub includes the following software.\n',
      section('Microsoft Edge WebView2 SDK', join(sdk, 'LICENSE.txt')),
      section('React and React DOM', join(root, 'node_modules', 'react', 'LICENSE')),
    ].join('\n'),
  );
  return file;
}

/** Facts fixed at build time: the version, and where updates come from and how they are checked. */
function writeBuildInfo(version) {
  const numeric = `${version.split('-')[0]}.0`;
  const repository = updateRepository();
  const key = publicKey();
  const file = join(obj, 'BuildInfo.g.cs');
  writeFileSync(
    file,
    [
      '// Written by desktop/pipeline.mjs. Do not edit.',
      'using System.Reflection;',
      `[assembly: AssemblyVersion("${numeric}")]`,
      `[assembly: AssemblyFileVersion("${numeric}")]`,
      `[assembly: AssemblyInformationalVersion("${version}")]`,
      '',
      'namespace StreamHub',
      '{',
      '    internal static class BuildInfo',
      '    {',
      `        public const string UpdateRepository = "${repository}";`,
      `        public const string UpdateKeyModulus = "${key?.modulus ?? ''}";`,
      `        public const string UpdateKeyExponent = "${key?.exponent ?? ''}";`,
      '    }',
      '}',
      '',
    ].join('\n'),
  );
  return { file, updates: repository && key ? repository : undefined };
}

/**
 * Build StreamHub.exe.
 *   skipWeb  reuse the existing dist/ instead of rebuilding the web app
 *   version  build as this version instead of the one in package.json (tests)
 *   out      folder to put StreamHub.exe in (default dist-desktop/)
 */
export async function build({ skipWeb = false, version = packageInfo().version, out = join(root, 'dist-desktop') } = {}) {
  checkPlatform();
  mkdirSync(obj, { recursive: true });
  const sdk = await restoreSdk();
  if (!skipWeb || !existsSync(join(root, 'dist', 'index.html'))) await buildWeb();
  const icon = makeIcon();
  const notices = writeNotices(sdk);
  const info = writeBuildInfo(version);

  step(`Compiling StreamHub.exe ${version}`);
  const lib = join(sdk, 'lib', 'net462');
  const core = join(lib, 'Microsoft.Web.WebView2.Core.dll');
  const forms = join(lib, 'Microsoft.Web.WebView2.WinForms.dll');
  const loader = join(sdk, 'runtimes', 'win-x64', 'native', 'WebView2Loader.dll');
  const exe = join(out, 'StreamHub.exe');
  const dist = join(root, 'dist');

  // Everything the exe carries inside it: name -> file.
  const packed = new Map([
    ['app.ico', icon],
    ['lib/Microsoft.Web.WebView2.Core.dll', core],
    ['lib/Microsoft.Web.WebView2.WinForms.dll', forms],
    ['native/WebView2Loader.dll', loader],
    ['web/third-party-notices.txt', notices],
  ]);
  for (const file of filesIn(dist)) packed.set(`web/${file.replaceAll('\\', '/')}`, join(dist, file));

  mkdirSync(out, { recursive: true });
  compile('app', [
    '/target:winexe',
    '/platform:x64',
    '/optimize+',
    '/debug-',
    '/warn:4',
    '/codepage:65001',
    `/out:${quote(exe)}`,
    `/win32icon:${quote(icon)}`,
    `/win32manifest:${quote(join(desktop, 'app.manifest'))}`,
    ...['System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'System.Net.Http', 'System.Web.Extensions'].map(
      (name) => `/r:${name}.dll`,
    ),
    `/r:${quote(core)}`,
    `/r:${quote(forms)}`,
    ...[...packed].map(([name, file]) => `/resource:${quote(file)},${name}`),
    ...sourceFiles().map(quote),
    quote(info.file),
  ]);

  const megabytes = (statSync(exe).size / 1024 / 1024).toFixed(1);
  console.log(`\nBuilt ${exe} (${megabytes} MB)`);
  console.log(info.updates ? `Updates: from github.com/${info.updates}` : 'Updates: off in this build (no repository and release key set up yet)');
  return { exe, version, updates: info.updates };
}

/** Run one of the scripts, turning failures into a short message and exit code. */
export async function main(task) {
  try {
    await task();
  } catch (error) {
    // Compilers and tools have already printed their own errors.
    if (!error.status) console.error(`\n${error.message}`);
    process.exit(1);
  }
}
