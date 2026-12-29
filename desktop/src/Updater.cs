using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Security.Cryptography;
using System.Threading.Tasks;

namespace StreamHub
{
    /// <summary>
    /// Keeps StreamHub up to date from the project's GitHub releases.
    ///
    ///   1. Ask GitHub for the latest release.
    ///   2. If it is newer, download StreamHub.exe and StreamHub.exe.sig from it.
    ///   3. Check the signature against the public key built into this exe. Only the holder
    ///      of the matching private key (the person who publishes releases) can produce it,
    ///      so a tampered download, or a release made by someone who broke into the GitHub
    ///      account, is thrown away.
    ///   4. Keep the verified file in the data folder. The next time StreamHub starts, it
    ///      swaps itself for that file (see Program.cs) and carries on as the new version.
    ///
    /// Nothing is installed with administrator rights, and nothing runs that failed step 3.
    /// </summary>
    internal sealed class Updater
    {
        public const string ExeName = "StreamHub.exe";
        public const string SignatureName = "StreamHub.exe.sig";

        private const int MaxFeedBytes = 512 * 1024;
        private const int MaxSignatureBytes = 8 * 1024;
        private const int MaxExeBytes = 64 * 1024 * 1024;

        /// <summary>What the updater is doing, for the Settings screen.</summary>
        internal sealed class Status
        {
            /// <summary>off | idle | checking | current | downloading | ready | failed</summary>
            public string State;
            public string Version;
            public string Detail;

            public Status(string state, string version, string detail)
            {
                State = state;
                Version = version;
                Detail = detail;
            }
        }

        internal sealed class Release
        {
            public Version Version;
            public string ExeUrl;
            public string SignatureUrl;
        }

        private static readonly HttpClient Http = CreateClient();

        private readonly string repository;
        private readonly byte[] modulus;
        private readonly byte[] exponent;
        private readonly Version current;
        private readonly string folder;
        private readonly string feedUrl;
        private readonly string downloadPrefix;
        private bool busy;
        private Status status;

        /// <summary>Raised (on the calling context of CheckAsync) whenever the status changes.</summary>
        public event Action<Status> Changed;

        /// <param name="repository">"owner/name" on GitHub; empty when this build has no update source.</param>
        /// <param name="testFeed">Tests only: a local address standing in for GitHub.</param>
        public Updater(string dataDir, string repository, string modulusBase64, string exponentBase64, Version current, string testFeed)
        {
            this.repository = repository ?? "";
            this.current = current;
            folder = PendingFolder(dataDir);
            modulus = Decode(modulusBase64);
            exponent = Decode(exponentBase64);

            if (testFeed != null)
            {
                feedUrl = testFeed.TrimEnd('/') + "/latest";
                downloadPrefix = testFeed.TrimEnd('/') + "/";
            }
            else
            {
                feedUrl = "https://api.github.com/repos/" + this.repository + "/releases/latest";
                downloadPrefix = "https://github.com/" + this.repository + "/releases/download/";
            }
            status = new Status(Available ? "idle" : "off", null, null);
        }

        /// <summary>False when this build wasn't given a release source and key; then nothing below does anything.</summary>
        public bool Available
        {
            get { return repository.Length > 0 && modulus.Length > 0 && exponent.Length > 0; }
        }

        public Status Current
        {
            get { return status; }
        }

        public string ReleasesPage
        {
            get { return Available ? "https://github.com/" + repository + "/releases/latest" : null; }
        }

        private static string PendingFolder(string dataDir)
        {
            return Path.Combine(dataDir, "updates");
        }

        private static HttpClient CreateClient()
        {
            HttpClient client = new HttpClient();
            client.Timeout = TimeSpan.FromMinutes(5);
            // GitHub's API turns away requests without a User-Agent.
            client.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "StreamHub-Updater");
            client.DefaultRequestHeaders.TryAddWithoutValidation("Accept", "application/vnd.github+json, application/octet-stream");
            return client;
        }

        // ------------------------------------------------------------ checking

        /// <summary>Looks for a newer release and, if there is one, downloads and verifies it.</summary>
        public async Task CheckAsync()
        {
            if (!Available || busy) return;
            busy = true;
            try
            {
                Set("checking", null, null);
                string feed = System.Text.Encoding.UTF8.GetString(await DownloadAsync(feedUrl, MaxFeedBytes));
                Release release = ParseRelease(feed, downloadPrefix, current);
                if (release == null)
                {
                    Version staged = VerifiedPendingVersion();
                    if (staged != null) Set("ready", Text(staged), null);
                    else Set("current", null, null);
                    return;
                }

                // Already downloaded on an earlier run?
                Version waiting = VerifiedPendingVersion();
                if (waiting != null && waiting >= release.Version)
                {
                    Set("ready", Text(waiting), null);
                    return;
                }

                Set("downloading", Text(release.Version), null);
                byte[] signature = DecodeSignature(await DownloadAsync(release.SignatureUrl, MaxSignatureBytes));
                byte[] exe = await DownloadAsync(release.ExeUrl, MaxExeBytes);
                if (signature == null || !Verify(exe, signature, modulus, exponent))
                {
                    Log.Info("Update " + release.Version + " failed its signature check and was discarded.");
                    Set("failed", null, "The update couldn't be verified as genuine, so it wasn't installed.");
                    return;
                }

                Version actual = Stage(exe, signature);
                if (actual == null)
                {
                    Set("failed", null, "The update wasn't newer than this version, so it wasn't installed.");
                    return;
                }
                Log.Info("Update " + actual + " downloaded and verified.");
                Set("ready", Text(actual), null);
            }
            catch (Exception error)
            {
                Log.Error("Update check", error);
                Set("failed", null, "Couldn't check for updates. StreamHub will try again later.");
            }
            finally
            {
                busy = false;
            }
        }

        private void Set(string state, string version, string detail)
        {
            status = new Status(state, version, detail);
            Action<Status> handler = Changed;
            if (handler != null) handler(status);
        }

        private static async Task<byte[]> DownloadAsync(string url, int maxBytes)
        {
            using (HttpResponseMessage response = await Http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead))
            {
                response.EnsureSuccessStatusCode();
                long? declared = response.Content.Headers.ContentLength;
                if (declared.HasValue && declared.Value > maxBytes) throw new InvalidDataException("Download is larger than expected.");

                using (Stream input = await response.Content.ReadAsStreamAsync())
                using (MemoryStream buffer = new MemoryStream())
                {
                    byte[] chunk = new byte[81920];
                    int read;
                    while ((read = await input.ReadAsync(chunk, 0, chunk.Length)) > 0)
                    {
                        if (buffer.Length + read > maxBytes) throw new InvalidDataException("Download is larger than expected.");
                        buffer.Write(chunk, 0, read);
                    }
                    return buffer.ToArray();
                }
            }
        }

        /// <summary>
        /// Reads GitHub's "latest release" answer. Returns the release only if it is newer than
        /// `current` and carries both files, at addresses under `downloadPrefix`.
        /// </summary>
        internal static Release ParseRelease(string json, string downloadPrefix, Version current)
        {
            Dictionary<string, object> feed = Json.ParseObject(json, MaxFeedBytes);
            Version version = ParseVersion(Json.Text(feed, "tag_name"));
            if (version == null || version <= current) return null;

            object list;
            if (!feed.TryGetValue("assets", out list)) return null;
            object[] assets = list as object[];
            if (assets == null) return null;

            Release release = new Release();
            release.Version = version;
            foreach (object item in assets)
            {
                Dictionary<string, object> asset = item as Dictionary<string, object>;
                string name = Json.Text(asset, "name");
                string url = Json.Text(asset, "browser_download_url");
                if (url == null || !url.StartsWith(downloadPrefix, StringComparison.Ordinal)) continue;
                if (name == ExeName) release.ExeUrl = url;
                else if (name == SignatureName) release.SignatureUrl = url;
            }
            return release.ExeUrl != null && release.SignatureUrl != null ? release : null;
        }

        /// <summary>"v1.2.3" or "1.2.3" as a four-part version; null for anything else.</summary>
        internal static Version ParseVersion(string text)
        {
            if (string.IsNullOrEmpty(text)) return null;
            text = text.Trim();
            if (text.StartsWith("v", StringComparison.OrdinalIgnoreCase)) text = text.Substring(1);
            Version parsed;
            if (!Version.TryParse(text, out parsed)) return null;
            return new Version(parsed.Major, parsed.Minor, Math.Max(0, parsed.Build), Math.Max(0, parsed.Revision));
        }

        private static string Text(Version version)
        {
            return version.Major + "." + version.Minor + "." + version.Build;
        }

        // ----------------------------------------------------------- verifying

        /// <summary>True when `signature` is the publisher's RSA signature (SHA-256) over `data`.</summary>
        internal static bool Verify(byte[] data, byte[] signature, byte[] modulus, byte[] exponent)
        {
            if (data == null || signature == null || modulus == null || modulus.Length == 0) return false;
            try
            {
                using (RSACng rsa = new RSACng())
                {
                    RSAParameters key = new RSAParameters();
                    key.Modulus = modulus;
                    key.Exponent = exponent;
                    rsa.ImportParameters(key);
                    return rsa.VerifyData(data, signature, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
                }
            }
            catch (CryptographicException)
            {
                return false;
            }
        }

        private static byte[] Decode(string base64)
        {
            if (string.IsNullOrEmpty(base64)) return new byte[0];
            try
            {
                return Convert.FromBase64String(base64);
            }
            catch (FormatException)
            {
                return new byte[0];
            }
        }

        private static byte[] DecodeSignature(byte[] file)
        {
            try
            {
                return Convert.FromBase64String(System.Text.Encoding.ASCII.GetString(file).Trim());
            }
            catch (FormatException)
            {
                return null;
            }
        }

        // ------------------------------------------------------------- staging

        /// <summary>Saves a verified update for the next start. Returns its version, or null if it isn't newer.</summary>
        private Version Stage(byte[] exe, byte[] signature)
        {
            Directory.CreateDirectory(folder);
            string target = Path.Combine(folder, ExeName);
            string temp = target + ".download";
            File.WriteAllBytes(temp, exe);

            // The version that counts is the one inside the signed file, not the release's label.
            Version actual = FileVersion(temp);
            if (actual == null || actual <= current)
            {
                TryDelete(temp);
                return null;
            }
            TryDelete(target);
            File.Move(temp, target);
            File.WriteAllText(Path.Combine(folder, SignatureName), Convert.ToBase64String(signature));
            return actual;
        }

        private Version VerifiedPendingVersion()
        {
            return Pending(folder, modulus, exponent, current) == null ? null : FileVersion(Path.Combine(folder, ExeName));
        }

        /// <summary>
        /// The update waiting to be installed, if there is one that is genuine and newer than
        /// `current`. Anything else found in the folder is deleted. Checked again here, at the
        /// moment of use, rather than trusting what was checked when it was downloaded.
        /// </summary>
        internal static string Pending(string folder, byte[] modulus, byte[] exponent, Version current)
        {
            string exe = Path.Combine(folder, ExeName);
            string signature = Path.Combine(folder, SignatureName);
            if (!File.Exists(exe)) return null;
            try
            {
                byte[] data = File.ReadAllBytes(exe);
                byte[] proof = Convert.FromBase64String(File.ReadAllText(signature).Trim());
                Version version = FileVersion(exe);
                if (Verify(data, proof, modulus, exponent) && version != null && version > current) return exe;
            }
            catch (Exception)
            {
                /* unreadable or damaged: fall through and clear it out */
            }
            TryDelete(exe);
            TryDelete(signature);
            return null;
        }

        /// <summary>Start-up: the verified update waiting for this build, or null.</summary>
        public static string PendingFor(string dataDir, string modulusBase64, string exponentBase64, Version current)
        {
            byte[] modulus = Decode(modulusBase64);
            if (modulus.Length == 0) return null;
            return Pending(PendingFolder(dataDir), modulus, Decode(exponentBase64), current);
        }

        /// <summary>
        /// Replaces the running program file with `pending`. Windows lets a running exe be
        /// renamed but not overwritten, so the old one is moved aside (and removed on the next
        /// start by CleanUp). If anything goes wrong the original is put back.
        /// </summary>
        public static void Install(string pending, string target)
        {
            string aside = target + ".old";
            TryDelete(aside);
            File.Move(target, aside);
            try
            {
                File.Copy(pending, target);
            }
            catch (Exception)
            {
                File.Move(aside, target);
                throw;
            }
            TryDelete(pending);
            TryDelete(Path.Combine(Path.GetDirectoryName(pending), SignatureName));
        }

        /// <summary>Removes the previous version left behind by Install.</summary>
        public static void CleanUp(string target)
        {
            string aside = target + ".old";
            // Right after an update the previous copy may still be shutting down; give it a moment.
            for (int attempt = 0; attempt < 10 && File.Exists(aside); attempt++)
            {
                TryDelete(aside);
                if (File.Exists(aside)) System.Threading.Thread.Sleep(150);
            }
        }

        internal static Version FileVersion(string path)
        {
            try
            {
                return ParseVersion(FileVersionInfo.GetVersionInfo(path).FileVersion);
            }
            catch (Exception)
            {
                return null;
            }
        }

        private static void TryDelete(string path)
        {
            try
            {
                if (File.Exists(path)) File.Delete(path);
            }
            catch (Exception)
            {
                /* still in use; it is checked again before it is ever used */
            }
        }
    }
}
