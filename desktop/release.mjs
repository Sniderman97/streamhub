/**
 * Makes a release of the desktop app, in two steps so that what gets published is exactly
 * what was tried first.
 *
 *   npm run release
 *       Builds StreamHub.exe and signs it, so that copies already out there will accept it
 *       as a genuine update. Nothing leaves this computer. Try dist-release/StreamHub.exe.
 *       (Its own folder, so a release never has to overwrite a copy that is running.)
 *
 *   npm run release -- --publish --notes="What changed"
 *       Uploads that same file to GitHub as a new release, which is what makes other
 *       people's copies update. Needs the GitHub CLI (gh), signed in.
 *
 * The version comes from package.json. Raise it first (npm version patch --no-git-tag-version):
 * copies only update to a version higher than their own.
 *
 * The first run creates the signing key. Its private half is saved outside the project (see
 * pipeline.mjs); keep a backup of it. If it is ever lost, a new key works, but everyone has
 * to download the next version by hand once.
 */
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  build,
  keyNumbers,
  main,
  packageInfo,
  privateKeyFile,
  publicKey,
  publicKeyFile,
  root,
  step,
  updateRepository,
} from './pipeline.mjs';

const out = join(root, 'dist-release');
const exe = join(out, 'StreamHub.exe');
const signatureFile = `${exe}.sig`;
/** What `npm run release` last built, so --publish can tell it is publishing that and nothing else. */
const recordFile = join(out, 'release.json');

const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Load the signing key, creating it on first use, and make sure it is the one builds check against. */
function signingKey() {
  const known = publicKey();

  if (!existsSync(privateKeyFile)) {
    if (known) {
      throw new Error(
        `This computer doesn't have the release signing key.\n` +
          `  Expected at: ${privateKeyFile}\n` +
          `Copy it there from your backup. If it is gone for good, delete ${publicKeyFile} and run this again to start a new key;\n` +
          `everyone will then need to download the next version by hand once.`,
      );
    }
    step('Creating the release signing key (first release only)');
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
    mkdirSync(dirname(privateKeyFile), { recursive: true });
    writeFileSync(privateKeyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx' });
    writeFileSync(publicKeyFile, `${JSON.stringify(keyNumbers(privateKey), null, 2)}\n`);
    console.log(`Private key: ${privateKeyFile}\n  Keep a backup of this file, and never share it or put it in the project.`);
    console.log(`Public key:  ${publicKeyFile}\n  This one is meant to be committed.`);
    return privateKey;
  }

  const privateKey = createPrivateKey(readFileSync(privateKeyFile));
  const numbers = keyNumbers(privateKey);
  if (!known) {
    writeFileSync(publicKeyFile, `${JSON.stringify(numbers, null, 2)}\n`);
  } else if (known.modulus !== numbers.modulus || known.exponent !== numbers.exponent) {
    throw new Error(`The signing key at ${privateKeyFile} doesn't match ${publicKeyFile}, so copies of the app would reject this release.`);
  }
  return privateKey;
}

async function buildAndSign() {
  if (!updateRepository()) {
    throw new Error('Set "repository" in package.json to the GitHub repository (for example "github:your-name/streamhub") first.\nA release built without it would never look for updates.');
  }
  const key = signingKey(); // before building, so the exe carries the public key
  const { version } = await build({ out });

  step('Signing');
  const bytes = readFileSync(exe);
  const signature = sign('sha256', bytes, key);
  if (!verify('sha256', bytes, key, signature)) throw new Error("The signature didn't verify; not releasing.");
  writeFileSync(signatureFile, `${signature.toString('base64')}\n`);
  writeFileSync(recordFile, `${JSON.stringify({ version, sha256: sha256(bytes) }, null, 2)}\n`);

  console.log(`${exe}\n${signatureFile}\nsha256 ${sha256(bytes)}`);
  console.log(`\nSigned v${version}. Try it, then publish it with: npm run release -- --publish`);
}

/** Upload what buildAndSign last produced, after checking it is intact, signed and the current version. */
function publish() {
  const repository = updateRepository();
  const { version } = packageInfo();
  if (!existsSync(exe) || !existsSync(signatureFile) || !existsSync(recordFile)) {
    throw new Error('Nothing to publish yet. Run "npm run release" first, and try the app it builds.');
  }

  const bytes = readFileSync(exe);
  const record = JSON.parse(readFileSync(recordFile, 'utf8'));
  if (record.version !== version || record.sha256 !== sha256(bytes)) {
    throw new Error(`dist-release/StreamHub.exe isn't the signed build of v${version}. Run "npm run release" again.`);
  }
  const key = publicKey();
  const publicHalf = createPublicKey({
    format: 'jwk',
    key: { kty: 'RSA', n: Buffer.from(key.modulus, 'base64').toString('base64url'), e: Buffer.from(key.exponent, 'base64').toString('base64url') },
  });
  const signature = Buffer.from(readFileSync(signatureFile, 'utf8').trim(), 'base64');
  if (!verify('sha256', bytes, publicHalf, signature)) {
    throw new Error("The signature doesn't match the project's key, so copies of the app would reject this release.");
  }

  try {
    execFileSync('gh', ['--version'], { stdio: 'ignore' });
  } catch {
    throw new Error('Publishing needs the GitHub CLI (gh), installed and signed in (gh auth login).');
  }
  step(`Publishing v${version} to github.com/${repository}`);
  execFileSync(
    'gh',
    [
      'release', 'create', `v${version}`, exe, signatureFile,
      '--repo', repository,
      '--title', `StreamHub ${version}`,
      '--notes', option('notes') ?? `StreamHub ${version}`,
    ],
    { stdio: 'inherit' },
  );
}

await main(async () => {
  if (process.argv.includes('--publish')) publish();
  else await buildAndSign();
});
