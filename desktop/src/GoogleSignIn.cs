using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace StreamHub
{
    /// <summary>
    /// "Sign in with Google" for the desktop app.
    ///
    /// Google doesn't allow its sign-in page inside an app's own window, so the page opens in
    /// the person's regular browser. Google then sends the browser back to a page this app
    /// serves on this computer only (http://localhost:5173/oauth/google), and that page hands
    /// the sign-in over. The listener exists only while a sign-in is in progress.
    ///
    /// The token is passed to the hub window and kept in memory there. It is never written
    /// to disk or to the log.
    /// </summary>
    internal sealed class GoogleSignIn
    {
        private const int MaxBodyBytes = 16 * 1024;
        private static readonly TimeSpan Patience = TimeSpan.FromMinutes(5);

        private static readonly Regex ClientIdPattern = new Regex(@"^[0-9A-Za-z_-]{1,120}\.apps\.googleusercontent\.com$");
        private static readonly Regex ScopePattern = new Regex(@"^https://www\.googleapis\.com/auth/[a-z._-]{1,60}$");
        private static readonly Regex TokenPattern = new Regex(@"^[A-Za-z0-9._~+/=-]{20,4096}$");

        internal sealed class Result
        {
            public string Token;
            public int ExpiresIn;
            public string Error;

            public static Result Failed(string message)
            {
                Result result = new Result();
                result.Error = message;
                return result;
            }
        }

        private sealed class Attempt
        {
            public HttpListener Listener;
            public string State;
            public TaskCompletionSource<Result> Done;
        }

        private readonly object gate = new object();
        private readonly string origin;
        private Attempt current;

        /// <summary>How the sign-in page gets opened. Tests swap this out so no browser appears.</summary>
        internal Func<string, bool> OpenBrowser = Shell.OpenInBrowser;

        public GoogleSignIn() : this(HubContent.Origin)
        {
        }

        /// <param name="origin">Where this app listens for Google's answer; only tests use anything but the default.</param>
        internal GoogleSignIn(string origin)
        {
            this.origin = origin;
        }

        /// <summary>Must be listed under "Authorized redirect URIs" on the Google OAuth client.</summary>
        public string RedirectUri
        {
            get { return origin + "/oauth/google"; }
        }

        /// <summary>Starts a sign-in. Completes with a token, or with a message saying why not.</summary>
        public Task<Result> StartAsync(string clientId, string scope)
        {
            if (clientId == null || !ClientIdPattern.IsMatch(clientId))
            {
                return Task.FromResult(Result.Failed("That doesn't look like a Google OAuth client ID. It ends in .apps.googleusercontent.com"));
            }
            if (scope == null || !ScopePattern.IsMatch(scope))
            {
                return Task.FromResult(Result.Failed("Unsupported sign-in request."));
            }

            Attempt attempt = new Attempt();
            attempt.State = RandomToken();
            attempt.Done = new TaskCompletionSource<Result>();
            attempt.Listener = new HttpListener();
            attempt.Listener.Prefixes.Add(origin + "/oauth/");

            lock (gate)
            {
                // A sign-in already under way is replaced by this one.
                if (current != null) Finish(current, Result.Failed("Sign-in was started again."));
                try
                {
                    attempt.Listener.Start();
                }
                catch (HttpListenerException error)
                {
                    Log.Error("Google sign-in listener", error);
                    return Task.FromResult(Result.Failed(
                        "StreamHub couldn't open its sign-in page because port 5173 is in use. Close the other program using it (the web version of StreamHub, for example) and try again."));
                }
                current = attempt;
            }

            Task.Run(delegate() { Serve(attempt); });
            Task.Delay(Patience).ContinueWith(delegate(Task t)
            {
                Finish(attempt, Result.Failed("Google sign-in timed out. Try again."));
            });

            string url = "https://accounts.google.com/o/oauth2/v2/auth"
                + "?client_id=" + Uri.EscapeDataString(clientId)
                + "&redirect_uri=" + Uri.EscapeDataString(RedirectUri)
                + "&response_type=token"
                + "&scope=" + Uri.EscapeDataString(scope)
                + "&state=" + attempt.State
                + "&include_granted_scopes=true";
            if (!OpenBrowser(url))
            {
                Finish(attempt, Result.Failed("Couldn't open your browser for Google sign-in."));
            }
            return attempt.Done.Task;
        }

        /// <summary>Gives up on a sign-in in progress (the app is closing).</summary>
        public void Cancel()
        {
            Attempt attempt;
            lock (gate) { attempt = current; }
            if (attempt != null) Finish(attempt, Result.Failed("Sign-in was cancelled."));
        }

        private void Finish(Attempt attempt, Result result)
        {
            if (!attempt.Done.TrySetResult(result)) return;
            lock (gate)
            {
                if (current == attempt) current = null;
            }
            try
            {
                attempt.Listener.Close();
            }
            catch (Exception)
            {
                /* already closed */
            }
        }

        private void Serve(Attempt attempt)
        {
            while (!attempt.Done.Task.IsCompleted)
            {
                HttpListenerContext context;
                try
                {
                    context = attempt.Listener.GetContext();
                }
                catch (Exception)
                {
                    return; // the listener was closed
                }

                Result result = null;
                try
                {
                    result = Handle(context, attempt.State);
                }
                catch (Exception error)
                {
                    Log.Error("Google sign-in request", error);
                    try { context.Response.Abort(); }
                    catch (Exception) { /* nothing left to do */ }
                }
                if (result != null) Finish(attempt, result);
            }
        }

        /// <summary>Answers one request. Returns the outcome once the sign-in page has reported it.</summary>
        private Result Handle(HttpListenerContext context, string expectedState)
        {
            HttpListenerRequest request = context.Request;
            HttpListenerResponse response = context.Response;
            response.Headers["Cache-Control"] = "no-store";
            response.Headers["X-Content-Type-Options"] = "nosniff";
            response.Headers["Referrer-Policy"] = "no-referrer";

            string path = request.Url.AbsolutePath;

            if (request.HttpMethod == "GET" && path == "/oauth/google")
            {
                string nonce = RandomToken();
                response.Headers["Content-Security-Policy"] =
                    "default-src 'none'; script-src 'nonce-" + nonce + "'; style-src 'nonce-" + nonce + "'; connect-src 'self'; base-uri 'none'; form-action 'none'";
                Send(response, 200, "text/html; charset=utf-8", LandingPage.Replace("{nonce}", nonce));
                return null;
            }

            if (request.HttpMethod == "POST" && path == "/oauth/token")
            {
                // Only our own page, loaded from this app, may report a sign-in.
                string sender = request.Headers["Origin"];
                if (sender != null && sender != origin)
                {
                    Send(response, 403, "text/plain; charset=utf-8", "Forbidden");
                    return null;
                }

                Dictionary<string, object> body = Json.ParseObject(ReadBody(request));
                string state = Json.Text(body, "state");
                if (body == null || !SameText(state, expectedState))
                {
                    Send(response, 400, "text/plain; charset=utf-8", "Bad Request");
                    return null;
                }

                Result result;
                string token = Json.Text(body, "access_token");
                string error = Json.Text(body, "error");
                if (token != null && TokenPattern.IsMatch(token))
                {
                    result = new Result();
                    result.Token = token;
                    int seconds;
                    if (!int.TryParse(Json.Text(body, "expires_in"), out seconds) || seconds <= 0 || seconds > 86400) seconds = 3600;
                    result.ExpiresIn = seconds;
                }
                else if (error == "access_denied")
                {
                    result = Result.Failed("Google sign-in was cancelled.");
                }
                else
                {
                    result = Result.Failed("Google sign-in didn't finish. Check the client ID and that " + RedirectUri + " is listed as a redirect URI.");
                }

                Send(response, 204, null, null);
                return result;
            }

            Send(response, 404, "text/plain; charset=utf-8", "Not Found");
            return null;
        }

        private static string ReadBody(HttpListenerRequest request)
        {
            if (!request.HasEntityBody || request.ContentLength64 > MaxBodyBytes) return null;
            using (Stream input = request.InputStream)
            using (MemoryStream buffer = new MemoryStream())
            {
                byte[] chunk = new byte[4096];
                int read;
                while ((read = input.Read(chunk, 0, chunk.Length)) > 0)
                {
                    if (buffer.Length + read > MaxBodyBytes) return null;
                    buffer.Write(chunk, 0, read);
                }
                return Encoding.UTF8.GetString(buffer.ToArray());
            }
        }

        private static void Send(HttpListenerResponse response, int status, string contentType, string body)
        {
            response.StatusCode = status;
            if (body == null)
            {
                response.Close();
                return;
            }
            byte[] bytes = Encoding.UTF8.GetBytes(body);
            response.ContentType = contentType;
            response.ContentLength64 = bytes.Length;
            response.OutputStream.Write(bytes, 0, bytes.Length);
            response.Close();
        }

        private static string RandomToken()
        {
            byte[] bytes = new byte[24];
            using (RandomNumberGenerator random = RandomNumberGenerator.Create())
            {
                random.GetBytes(bytes);
            }
            return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
        }

        private static bool SameText(string a, string b)
        {
            if (a == null || b == null || a.Length != b.Length) return false;
            int difference = 0;
            for (int i = 0; i < a.Length; i++) difference |= a[i] ^ b[i];
            return difference == 0;
        }

        // Google puts the sign-in in the part of the address after "#", which only the page
        // itself can read; the page passes it to the app and wipes it from the address bar.
        private const string LandingPage = @"<!doctype html>
<html lang=""en"">
<head>
<meta charset=""utf-8"">
<meta name=""viewport"" content=""width=device-width, initial-scale=1"">
<title>StreamHub sign-in</title>
<style nonce=""{nonce}"">
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #05050b; color: #e9e6ff; font: 500 18px/1.5 'Segoe UI', system-ui, sans-serif; }
  main { max-width: 28rem; padding: 2rem; text-align: center; }
  h1 { margin: 0 0 0.5rem; font-size: 1.5rem; }
  p { margin: 0; color: #b6b0d8; }
</style>
</head>
<body>
<main><h1 id=""title"">Finishing sign-in…</h1><p id=""text"">One moment.</p></main>
<script nonce=""{nonce}"">
(function () {
  var fragment = new URLSearchParams(location.hash.slice(1));
  var query = new URLSearchParams(location.search);
  history.replaceState(null, '', location.pathname);

  var report = {
    state: fragment.get('state') || query.get('state'),
    access_token: fragment.get('access_token'),
    expires_in: fragment.get('expires_in'),
    error: fragment.get('error') || query.get('error')
  };
  if (!report.access_token && !report.error) report.error = 'no_token';

  function show(title, text) {
    document.getElementById('title').textContent = title;
    document.getElementById('text').textContent = text;
  }
  function failed() {
    show(""Sign-in didn't finish"", 'Go back to StreamHub and try again.');
  }

  fetch('/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(report)
  }).then(function (response) {
    if (!response.ok || report.error) return failed();
    show(""You're signed in"", 'You can close this tab and go back to StreamHub.');
  }).catch(failed);
})();
</script>
</body>
</html>";
    }
}
