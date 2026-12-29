/**
 * Makes a release of the desktop app: builds StreamHub.exe and signs it, so that copies
 * already out there will accept it as a genuine update.
 *
 *   npm run release                    build and sign. Nothing leaves this computer.
 *   npm run release -- --publish       also upload it to GitHub as a new release, which is
 *                                      what makes other people's copies update. Needs the
 *                                      GitHub CLI (gh), signed in.
 *       --notes="What changed"         the release notes to publish with it
 *
 * The version comes from package.json. Raise it first (npm version patch --no-git-tag-version):
 * copies only update to a version higher than their own.
 *
 * The first run creates the signing key. Its private half is saved outside the project (see
 * pipeline.mjs); keep a backup of it. If it is ever lost, a new key works, but everyone has
 * to download the next version by hand once.
 */
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { build, keyNumbers, main, privateKeyFile, publicKey, publicKeyFile, step, updateRepository } from './pipeline.mjs';

const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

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

function publish(repository, version, files, notes) {
  if (!repository) throw new Error('Set "repository" in package.json to the GitHub repository (for example "github:your-name/streamhub") before publishing.');
  try {
    execFileSync('gh', ['--version'], { stdio: 'ignore' });
  } catch {
    throw new Error('Publishing needs the GitHub CLI (gh), installed and signed in (gh auth login).');
  }
  step(`Publishing v${version} to github.com/${repository}`);
  execFileSync(
    'gh',
    ['release', 'create', `v${version}`, ...files, '--repo', repository, '--title', `StreamHub ${version}`, '--notes', notes],
    { stdio: 'inherit' },
  );
}

await main(async () => {
  const key = signingKey(); // before building, so the exe carries the public key
  const { exe, version } = await build();

  step('Signing');
  const bytes = readFileSync(exe);
  const signature = sign('sha256', bytes, key);
  if (!verify('sha256', bytes, key, signature)) throw new Error("The signature didn't verify; not releasing.");
  const signatureFile = `${exe}.sig`;
  writeFileSync(signatureFile, `${signature.toString('base64')}\n`);
  console.log(`${exe}\n${signatureFile}\nsha256 ${createHash('sha256').update(bytes).digest('hex')}`);

  const repository = updateRepository();
  if (process.argv.includes('--publish')) {
    publish(repository, version, [exe, signatureFile], option('notes') ?? `StreamHub ${version}`);
  } else {
    console.log(`\nSigned v${version}. To make copies of the app update to it, publish it: npm run release -- --publish`);
  }
});
