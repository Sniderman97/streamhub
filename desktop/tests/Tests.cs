using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

// Tests for the desktop app's own code. Run with: npm run desktop:test
// (C# 5, like the rest of desktop/: no test framework, just checks and a tally.)

namespace StreamHub
{
    internal static class Tests
    {
        private static int passed;
        private static int failed;

        private static int Main(string[] args)
        {
            string fakeUpdate = args[0];
            string scratch = Path.Combine(Path.GetTempPath(), "streamhub-tests-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(scratch);
            try
            {
                Group("YouTube lookups only ever go to YouTube", YouTubeLookups);
                Group("Only web addresses are opened", WebAddresses);
                Group("Command-line switches", Switches);
                Group("Versions and release listings", Releases);
                Group("Update signatures", Signatures);
                Group("Downloading and installing an update", delegate { Updates(fakeUpdate, scratch); });
                Group("Google sign-in hand-off", GoogleHandOff);
            }
            finally
            {
                try { Directory.Delete(scratch, true); }
                catch (Exception) { /* leave it for the temp cleaner */ }
            }

            Console.WriteLine();
            Console.WriteLine(failed == 0 ? passed + " checks passed." : failed + " of " + (passed + failed) + " checks FAILED.");
            return failed == 0 ? 0 : 1;
        }

        private static void Group(string name, Action body)
        {
            Console.WriteLine();
            Console.WriteLine(name);
            try
            {
                body();
            }
            catch (Exception error)
            {
                failed++;
                Console.WriteLine("  FAIL  stopped by " + error.GetType().Name + ": " + error.Message);
            }
        }

        private static void Check(string what, bool condition)
        {
            if (condition) passed++;
            else failed++;
            Console.WriteLine((condition ? "  ok    " : "  FAIL  ") + what);
        }

        private static void Same(string what, object expected, object actual)
        {
            bool same = Equals(expected, actual);
            Check(same ? what : what + "  (expected " + (expected ?? "null") + ", got " + (actual ?? "null") + ")", same);
        }

        // ------------------------------------------------------------------

        private static void YouTubeLookups()
        {
            Same("a channel's uploads feed",
                "https://www.youtube.com/feeds/videos.xml?playlist_id=UULFwdh3MTrFq3sXlB4ct8B-Fg",
                HubContent.YouTubeTarget("/api/youtube/feed", "?playlist_id=UULFwdh3MTrFq3sXlB4ct8B-Fg"));
            Same("a channel feed by channel id",
                "https://www.youtube.com/feeds/videos.xml?channel_id=UCwdh3MTrFq3sXlB4ct8B-Fg",
                HubContent.YouTubeTarget("/api/youtube/feed", "?channel_id=UCwdh3MTrFq3sXlB4ct8B-Fg"));
            Same("a channel page by handle", "https://www.youtube.com/@NASA", HubContent.YouTubeTarget("/api/youtube/handle/NASA", ""));
            Same("an id with path tricks is refused", null, HubContent.YouTubeTarget("/api/youtube/feed", "?playlist_id=../../etc/passwd"));
            Same("an id carrying extra parameters is refused", null, HubContent.YouTubeTarget("/api/youtube/feed", "?playlist_id=abc%26x%3Dhttp://evil.example"));
            Same("a handle with a slash is refused", null, HubContent.YouTubeTarget("/api/youtube/handle/a%2Fb", ""));
            Same("a handle pointing at another site is refused", null, HubContent.YouTubeTarget("/api/youtube/handle/x@evil.example", ""));
            Same("no id, no lookup", null, HubContent.YouTubeTarget("/api/youtube/feed", ""));
            Same("nothing else under /api/ exists", null, HubContent.YouTubeTarget("/api/anything", "?url=https://evil.example"));
        }

        private static void WebAddresses()
        {
            Check("https", Shell.WebAddress("https://www.netflix.com/title/80057281") != null);
            Check("http", Shell.WebAddress("http://example.com/") != null);
            Check("javascript: is refused", Shell.WebAddress("javascript:alert(1)") == null);
            Check("file: is refused", Shell.WebAddress("file:///C:/Windows/System32/calc.exe") == null);
            Check("a program path is refused", Shell.WebAddress("C:\\Windows\\System32\\calc.exe") == null);
            Check("an app link (nflx://) is refused", Shell.WebAddress("nflx://www.netflix.com/title/1") == null);
            Check("a relative address is refused", Shell.WebAddress("/title/1") == null);
            Check("nothing is refused", Shell.WebAddress(null) == null && Shell.WebAddress("") == null);
            Check("an absurdly long address is refused", Shell.WebAddress("https://example.com/" + new string('a', 5000)) == null);
        }

        private static void Switches()
        {
            string data = Path.Combine(Path.GetTempPath(), "streamhub-tests-options");
            Func<string, Options> parse = delegate(string arg) { return Options.Parse(new[] { "--data-dir=" + data, arg }); };

            Same("--dev uses the local dev server", "http://localhost:5173", parse("--dev").DevUrl);
            Same("--dev= accepts this computer", "http://127.0.0.1:3000", parse("--dev=http://127.0.0.1:3000/").DevUrl);
            Same("--dev= refuses another computer", null, parse("--dev=http://evil.example").DevUrl);
            Same("--dev= refuses https elsewhere", null, parse("--dev=https://example.com").DevUrl);
            Same("--update-feed= accepts this computer", "http://127.0.0.1:8123", parse("--update-feed=http://127.0.0.1:8123").UpdateFeed);
            Same("--update-feed= refuses another computer", null, parse("--update-feed=http://updates.evil.example").UpdateFeed);
            Same("--debug-port in range", 9333, parse("--debug-port=9333").DebugPort);
            Same("--debug-port out of range is ignored", 0, parse("--debug-port=80").DebugPort);
            Check("no diagnostics unless asked", !parse("--something-else").Diagnostics);
            try { Directory.Delete(data, true); }
            catch (Exception) { /* fine */ }
        }

        private static string Listing(string tag, string exeUrl, string signatureUrl)
        {
            StringBuilder json = new StringBuilder("{\"tag_name\":\"" + tag + "\",\"assets\":[");
            if (exeUrl != null) json.Append("{\"name\":\"StreamHub.exe\",\"browser_download_url\":\"" + exeUrl + "\"},");
            if (signatureUrl != null) json.Append("{\"name\":\"StreamHub.exe.sig\",\"browser_download_url\":\"" + signatureUrl + "\"},");
            json.Append("{\"name\":\"notes.txt\",\"browser_download_url\":\"https://example.com/notes.txt\"}]}");
            return json.ToString();
        }

        private static void Releases()
        {
            Same("v1.2.3", new Version(1, 2, 3, 0), Updater.ParseVersion("v1.2.3"));
            Same("1.2", new Version(1, 2, 0, 0), Updater.ParseVersion("1.2"));
            Same("not a version", null, Updater.ParseVersion("banana"));
            Check("0.10.0 is newer than 0.9.0", Updater.ParseVersion("0.10.0") > Updater.ParseVersion("0.9.0"));

            const string prefix = "https://github.com/someone/streamhub/releases/download/";
            Version current = new Version(0, 1, 0, 0);
            string exe = prefix + "v0.2.0/StreamHub.exe";
            string signature = prefix + "v0.2.0/StreamHub.exe.sig";

            Updater.Release release = Updater.ParseRelease(Listing("v0.2.0", exe, signature), prefix, current);
            Check("a newer release with both files is offered", release != null && release.ExeUrl == exe && release.SignatureUrl == signature);
            Same("the same version is not", null, Updater.ParseRelease(Listing("v0.1.0", exe, signature), prefix, current));
            Same("an older version is not", null, Updater.ParseRelease(Listing("v0.0.9", exe, signature), prefix, current));
            Same("a release without a signature is not", null, Updater.ParseRelease(Listing("v0.2.0", exe, null), prefix, current));
            Same("files hosted somewhere else are not", null,
                Updater.ParseRelease(Listing("v0.2.0", "https://evil.example/StreamHub.exe", signature), prefix, current));
            Same("another repository's files are not", null,
                Updater.ParseRelease(Listing("v0.2.0", "https://github.com/other/streamhub/releases/download/v0.2.0/StreamHub.exe", signature), prefix, current));
            Same("nonsense is not", null, Updater.ParseRelease("<html>rate limited</html>", prefix, current));
        }

        private static void Signatures()
        {
            byte[] data = Encoding.UTF8.GetBytes("pretend this is StreamHub.exe");
            using (RSACng publisher = new RSACng(2048))
            using (RSACng stranger = new RSACng(2048))
            {
                RSAParameters key = publisher.ExportParameters(false);
                RSAParameters other = stranger.ExportParameters(false);
                byte[] signature = publisher.SignData(data, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);

                Check("the publisher's signature is accepted", Updater.Verify(data, signature, key.Modulus, key.Exponent));

                byte[] changed = (byte[])data.Clone();
                changed[3] ^= 1;
                Check("a file changed by one bit is rejected", !Updater.Verify(changed, signature, key.Modulus, key.Exponent));
                Check("someone else's signature is rejected",
                    !Updater.Verify(data, stranger.SignData(data, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1), key.Modulus, key.Exponent));
                Check("checking against the wrong key is rejected", !Updater.Verify(data, signature, other.Modulus, other.Exponent));
                Check("an empty signature is rejected", !Updater.Verify(data, new byte[0], key.Modulus, key.Exponent));
                Check("no key means no update", !Updater.Verify(data, signature, new byte[0], key.Exponent));
            }
        }

        // ------------------------------------------------------------------

        private static int FreePort()
        {
            TcpListener probe = new TcpListener(IPAddress.Loopback, 0);
            probe.Start();
            int port = ((IPEndPoint)probe.LocalEndpoint).Port;
            probe.Stop();
            return port;
        }

        /// <summary>A stand-in for GitHub: serves whatever is in `files` until disposed.</summary>
        private sealed class LocalSite : IDisposable
        {
            public readonly string Address;
            public readonly Dictionary<string, byte[]> Files = new Dictionary<string, byte[]>();
            private readonly HttpListener listener = new HttpListener();

            public LocalSite()
            {
                Address = "http://localhost:" + FreePort();
                listener.Prefixes.Add(Address + "/");
                listener.Start();
                Thread thread = new Thread(Serve);
                thread.IsBackground = true;
                thread.Start();
            }

            private void Serve()
            {
                while (true)
                {
                    HttpListenerContext context;
                    try { context = listener.GetContext(); }
                    catch (Exception) { return; }

                    byte[] body;
                    lock (Files)
                    {
                        if (!Files.TryGetValue(context.Request.Url.AbsolutePath, out body)) body = null;
                    }
                    context.Response.StatusCode = body == null ? 404 : 200;
                    if (body != null) context.Response.OutputStream.Write(body, 0, body.Length);
                    context.Response.Close();
                }
            }

            public void Set(string path, byte[] body)
            {
                lock (Files) { Files[path] = body; }
            }

            public void Dispose()
            {
                listener.Close();
            }
        }

        private static void Updates(string fakeUpdate, string scratch)
        {
            byte[] newExe = File.ReadAllBytes(fakeUpdate); // reports itself as version 9.9.9
            using (RSACng publisher = new RSACng(2048))
            using (LocalSite site = new LocalSite())
            {
                RSAParameters key = publisher.ExportParameters(false);
                string modulus = Convert.ToBase64String(key.Modulus);
                string exponent = Convert.ToBase64String(key.Exponent);
                byte[] signature = publisher.SignData(newExe, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
                byte[] signatureFile = Encoding.ASCII.GetBytes(Convert.ToBase64String(signature) + "\n");

                Action<string> offer = delegate(string tag)
                {
                    site.Set("/latest", Encoding.UTF8.GetBytes(Listing(tag, site.Address + "/StreamHub.exe", site.Address + "/StreamHub.exe.sig")));
                };
                Func<string, Version, Updater> updaterIn = delegate(string name, Version current)
                {
                    return new Updater(Path.Combine(scratch, name), "someone/streamhub", modulus, exponent, current, site.Address);
                };
                Version old = new Version(0, 1, 0, 0);

                // A genuine newer release.
                offer("v9.9.9");
                site.Set("/StreamHub.exe", newExe);
                site.Set("/StreamHub.exe.sig", signatureFile);
                Updater updater = updaterIn("genuine", old);
                List<string> states = new List<string>();
                updater.Changed += delegate(Updater.Status s) { states.Add(s.State); };
                updater.CheckAsync().Wait();
                Same("a genuine newer release ends up ready", "ready", updater.Current.State);
                Same("it reports the version inside the file", "9.9.9", updater.Current.Version);
                Same("the hub hears each stage", "checking,downloading,ready", string.Join(",", states));

                string pending = Updater.PendingFor(Path.Combine(scratch, "genuine"), modulus, exponent, old);
                Check("it is waiting for the next start", pending != null && File.Exists(pending));

                // Installing it: the "running program" is replaced, the old one moved aside.
                string program = Path.Combine(scratch, "StreamHub.exe");
                File.WriteAllText(program, "the old version");
                Updater.Install(pending, program);
                Check("installing swaps in the new file", Equal(File.ReadAllBytes(program), newExe));
                Same("the old file is kept aside until the next start", "the old version", File.ReadAllText(program + ".old"));
                Check("the waiting copy is used up", !File.Exists(pending));
                Updater.CleanUp(program);
                Check("the next start clears the old file away", !File.Exists(program + ".old"));
                Same("nothing is left to install twice", null, Updater.PendingFor(Path.Combine(scratch, "genuine"), modulus, exponent, old));

                // A download that was tampered with.
                byte[] tampered = (byte[])newExe.Clone();
                tampered[tampered.Length / 2] ^= 0x40;
                site.Set("/StreamHub.exe", tampered);
                updater = updaterIn("tampered", old);
                updater.CheckAsync().Wait();
                Same("a tampered download is refused", "failed", updater.Current.State);
                Same("and nothing is kept from it", null, Updater.PendingFor(Path.Combine(scratch, "tampered"), modulus, exponent, old));

                // A genuine but old file passed off as a new release.
                site.Set("/StreamHub.exe", newExe);
                offer("v99.0.0");
                updater = updaterIn("replayed", new Version(10, 0, 0, 0));
                updater.CheckAsync().Wait();
                Same("an old version relabelled as new is refused", "failed", updater.Current.State);
                Same("and nothing is kept from it either", null,
                    Updater.PendingFor(Path.Combine(scratch, "replayed"), modulus, exponent, new Version(10, 0, 0, 0)));

                // Nothing newer.
                offer("v0.1.0");
                updater = updaterIn("current", old);
                updater.CheckAsync().Wait();
                Same("no newer release means up to date", "current", updater.Current.State);

                // Something planted in the updates folder without a valid signature.
                string planted = Path.Combine(scratch, "planted", "updates");
                Directory.CreateDirectory(planted);
                File.WriteAllBytes(Path.Combine(planted, "StreamHub.exe"), newExe);
                File.WriteAllText(Path.Combine(planted, "StreamHub.exe.sig"), Convert.ToBase64String(new byte[384]));
                Same("a file planted in the updates folder is not installed", null,
                    Updater.PendingFor(Path.Combine(scratch, "planted"), modulus, exponent, old));
                Check("and it is deleted", !File.Exists(Path.Combine(planted, "StreamHub.exe")));

                // GitHub unreachable.
                site.Dispose();
                updater = updaterIn("offline", old);
                updater.CheckAsync().Wait();
                Same("no connection is reported, not fatal", "failed", updater.Current.State);

                // A build with no update source does nothing at all.
                Updater off = new Updater(Path.Combine(scratch, "off"), "", "", "", old, null);
                off.CheckAsync().Wait();
                Same("a build without a release source stays off", "off", off.Current.State);
            }
        }

        private static bool Equal(byte[] a, byte[] b)
        {
            if (a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
            return true;
        }

        // ------------------------------------------------------------------

        private static string QueryValue(string url, string name)
        {
            foreach (string pair in new Uri(url).Query.TrimStart('?').Split('&'))
            {
                int equals = pair.IndexOf('=');
                if (equals > 0 && pair.Substring(0, equals) == name) return Uri.UnescapeDataString(pair.Substring(equals + 1));
            }
            return null;
        }

        private static HttpResponseMessage Post(HttpClient http, string url, string json, string origin)
        {
            HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Post, url);
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");
            if (origin != null) request.Headers.TryAddWithoutValidation("Origin", origin);
            return http.SendAsync(request).Result;
        }

        private static void GoogleHandOff()
        {
            const string clientId = "1234567890-abcdefg.apps.googleusercontent.com";
            const string scope = "https://www.googleapis.com/auth/youtube.force-ssl";
            const string token = "pretend-access-token-for-tests-only"; // not shaped like a real one, on purpose
            string origin = "http://localhost:" + FreePort();

            using (HttpClient http = new HttpClient())
            {
                http.Timeout = TimeSpan.FromSeconds(10);
                GoogleSignIn signIn = new GoogleSignIn(origin);
                string opened = null;
                signIn.OpenBrowser = delegate(string url) { opened = url; return true; };

                Check("a made-up client ID is refused before anything opens",
                    signIn.StartAsync("not-a-client-id", scope).Result.Error != null && opened == null);
                Check("an unexpected permission is refused",
                    signIn.StartAsync(clientId, "https://www.googleapis.com/auth/drive https://evil.example").Result.Error != null && opened == null);

                Task<GoogleSignIn.Result> pending = signIn.StartAsync(clientId, scope);
                Check("the browser is sent to Google", opened != null && opened.StartsWith("https://accounts.google.com/o/oauth2/v2/auth?", StringComparison.Ordinal));
                Same("with the client ID", clientId, QueryValue(opened, "client_id"));
                Same("asking to come back to this app", origin + "/oauth/google", QueryValue(opened, "redirect_uri"));
                Same("for the YouTube permission only", scope, QueryValue(opened, "scope"));
                string state = QueryValue(opened, "state");
                Check("with a one-time code to recognise the answer", state != null && state.Length >= 32);

                HttpResponseMessage page = http.GetAsync(origin + "/oauth/google").Result;
                string html = page.Content.ReadAsStringAsync().Result;
                Check("the return page is served", page.StatusCode == HttpStatusCode.OK && html.Contains("Finishing sign-in"));
                IEnumerable<string> policy;
                Check("locked down so only its own script runs",
                    page.Headers.TryGetValues("Content-Security-Policy", out policy) && string.Join(" ", policy).Contains("default-src 'none'"));

                string good = "{\"state\":\"" + state + "\",\"access_token\":\"" + token + "\",\"expires_in\":\"3599\"}";
                string wrongState = good.Replace(state, new string('0', state.Length));
                Same("an answer with the wrong code is refused", HttpStatusCode.BadRequest, Post(http, origin + "/oauth/token", wrongState, origin).StatusCode);
                Same("an answer from another website is refused", HttpStatusCode.Forbidden, Post(http, origin + "/oauth/token", good, "https://evil.example").StatusCode);
                Check("neither ended the sign-in", !pending.IsCompleted);

                Same("the real answer is accepted", HttpStatusCode.NoContent, Post(http, origin + "/oauth/token", good, origin).StatusCode);
                Check("the sign-in completes", pending.Wait(5000));
                Same("with the token", token, pending.Result.Token);
                Same("and how long it lasts", 3599, pending.Result.ExpiresIn);

                // Windows may keep the connection itself open for a moment; what matters is
                // that the sign-in page is no longer being served.
                bool closed;
                try { closed = http.GetAsync(origin + "/oauth/google").Result.StatusCode != HttpStatusCode.OK; }
                catch (Exception) { closed = true; }
                Check("then the app stops serving the page", closed);

                // Saying no at Google.
                opened = null;
                pending = signIn.StartAsync(clientId, scope);
                string denied = "{\"state\":\"" + QueryValue(opened, "state") + "\",\"error\":\"access_denied\"}";
                Post(http, origin + "/oauth/token", denied, origin);
                Check("declining at Google is reported as cancelled",
                    pending.Wait(5000) && pending.Result.Token == null && pending.Result.Error.Contains("cancelled"));

                // Starting again replaces a sign-in left hanging.
                Task<GoogleSignIn.Result> first = signIn.StartAsync(clientId, scope);
                Task<GoogleSignIn.Result> second = signIn.StartAsync(clientId, scope);
                Check("a second attempt replaces the first", first.Wait(5000) && first.Result.Error != null && !second.IsCompleted);
                signIn.Cancel();
                Check("closing the app ends a sign-in in progress", second.Wait(5000) && second.Result.Error != null);
            }
        }
    }
}
