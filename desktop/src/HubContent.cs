using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace StreamHub
{
    /// <summary>
    /// Serves the hub's own pages to its window. Nothing listens on a network port: the
    /// window's requests for http://localhost:5173/... are answered here, in-process, from
    /// the files built into the exe.
    ///
    /// It also answers the two /api/youtube/ lookups that the web version gets from its dev
    /// server (YouTube's public feeds can't be read from a web page directly).
    /// </summary>
    internal sealed class HubContent
    {
        /// <summary>Same address as the web version, so both keep the same saved settings format and links.</summary>
        public const string Origin = "http://localhost:5173";

        private const int MaxUpstreamBytes = 5 * 1024 * 1024;

        // Only what the hub needs: its own files, the data services it calls, and YouTube embeds.
        private const string ContentSecurityPolicy =
            "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
            "img-src 'self' data: https:; font-src 'self' data:; " +
            "connect-src 'self' https://api.themoviedb.org https://www.wikidata.org https://www.googleapis.com https://oauth2.googleapis.com; " +
            "frame-src https://www.youtube.com https://www.youtube-nocookie.com; " +
            "base-uri 'none'; form-action 'none'";

        private static readonly Regex YouTubeId = new Regex(@"^[A-Za-z0-9_-]{10,64}$");
        private static readonly Regex YouTubeHandle = new Regex(@"^[\p{L}\p{N}._-]{1,60}$");

        private static readonly Dictionary<string, string> ContentTypes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" },
            { ".js", "text/javascript; charset=utf-8" },
            { ".css", "text/css; charset=utf-8" },
            { ".svg", "image/svg+xml" },
            { ".png", "image/png" },
            { ".jpg", "image/jpeg" },
            { ".ico", "image/x-icon" },
            { ".json", "application/json; charset=utf-8" },
            { ".txt", "text/plain; charset=utf-8" },
            { ".woff2", "font/woff2" },
        };

        private static readonly HttpClient Http = CreateClient();

        internal sealed class Reply
        {
            public int Status;
            public string Reason;
            public string ContentType;
            public byte[] Body;

            public string Headers
            {
                get
                {
                    StringBuilder headers = new StringBuilder();
                    headers.Append("Content-Type: ").Append(ContentType).Append("\r\n");
                    headers.Append("Cache-Control: no-store\r\n");
                    headers.Append("X-Content-Type-Options: nosniff");
                    if (ContentType.StartsWith("text/html", StringComparison.Ordinal))
                    {
                        headers.Append("\r\nContent-Security-Policy: ").Append(ContentSecurityPolicy);
                    }
                    return headers.ToString();
                }
            }

            public static Reply Text(int status, string reason)
            {
                Reply reply = new Reply();
                reply.Status = status;
                reply.Reason = reason;
                reply.ContentType = "text/plain; charset=utf-8";
                reply.Body = Encoding.UTF8.GetBytes(reason);
                return reply;
            }
        }

        private static HttpClient CreateClient()
        {
            // Let Windows pick the TLS version (1.2 or 1.3).
            ServicePointManager.SecurityProtocol = SecurityProtocolType.SystemDefault;

            HttpClientHandler handler = new HttpClientHandler();
            handler.UseCookies = false;
            handler.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;

            HttpClient client = new HttpClient(handler);
            client.Timeout = TimeSpan.FromSeconds(15);
            client.MaxResponseContentBufferSize = MaxUpstreamBytes;
            client.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StreamHub");
            client.DefaultRequestHeaders.TryAddWithoutValidation("Accept-Language", "en-US,en;q=0.9");
            return client;
        }

        /// <summary>Answers one request from the hub window.</summary>
        public async Task<Reply> AnswerAsync(string method, string url)
        {
            Uri uri;
            if (!Uri.TryCreate(url, UriKind.Absolute, out uri)) return Reply.Text(400, "Bad Request");
            if (!string.Equals(method, "GET", StringComparison.OrdinalIgnoreCase)) return Reply.Text(405, "Method Not Allowed");

            string path = uri.AbsolutePath;
            if (path.StartsWith("/api/", StringComparison.Ordinal))
            {
                string target = YouTubeTarget(path, uri.Query);
                if (target == null) return Reply.Text(404, "Not Found");
                try
                {
                    return await FetchAsync(target);
                }
                catch (Exception error)
                {
                    Log.Error("Fetch " + path, error);
                    return Reply.Text(502, "Bad Gateway");
                }
            }
            return File(path);
        }

        /// <summary>
        /// The one YouTube address a request maps to, or null. The host is fixed and every
        /// piece taken from the request is checked, so this can't be pointed anywhere else.
        /// </summary>
        internal static string YouTubeTarget(string path, string query)
        {
            if (path == "/api/youtube/feed")
            {
                Dictionary<string, string> values = ParseQuery(query);
                string id;
                if (values.TryGetValue("playlist_id", out id) && YouTubeId.IsMatch(id))
                {
                    return "https://www.youtube.com/feeds/videos.xml?playlist_id=" + id;
                }
                if (values.TryGetValue("channel_id", out id) && YouTubeId.IsMatch(id))
                {
                    return "https://www.youtube.com/feeds/videos.xml?channel_id=" + id;
                }
                return null;
            }

            const string handlePrefix = "/api/youtube/handle/";
            if (path.StartsWith(handlePrefix, StringComparison.Ordinal))
            {
                string handle;
                try
                {
                    handle = Uri.UnescapeDataString(path.Substring(handlePrefix.Length));
                }
                catch (UriFormatException)
                {
                    return null;
                }
                if (!YouTubeHandle.IsMatch(handle)) return null;
                return "https://www.youtube.com/@" + Uri.EscapeDataString(handle);
            }
            return null;
        }

        private static Dictionary<string, string> ParseQuery(string query)
        {
            Dictionary<string, string> values = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (string pair in query.TrimStart('?').Split(new[] { '&' }, StringSplitOptions.RemoveEmptyEntries))
            {
                int equals = pair.IndexOf('=');
                if (equals <= 0) continue;
                try
                {
                    values[Uri.UnescapeDataString(pair.Substring(0, equals))] = Uri.UnescapeDataString(pair.Substring(equals + 1));
                }
                catch (UriFormatException)
                {
                    /* skip a malformed pair */
                }
            }
            return values;
        }

        private static async Task<Reply> FetchAsync(string target)
        {
            using (HttpResponseMessage response = await Http.GetAsync(target))
            {
                Reply reply = new Reply();
                reply.Status = (int)response.StatusCode;
                reply.Reason = response.ReasonPhrase ?? "OK";
                reply.Body = await response.Content.ReadAsByteArrayAsync();
                reply.ContentType = response.Content.Headers.ContentType != null
                    ? response.Content.Headers.ContentType.ToString()
                    : "application/octet-stream";
                // The page only ever reads these as text; never let an upstream page run as one of ours.
                if (reply.ContentType.StartsWith("text/html", StringComparison.OrdinalIgnoreCase))
                {
                    reply.ContentType = "text/plain; charset=utf-8";
                }
                return reply;
            }
        }

        private static Reply File(string path)
        {
            if (path == "/" || path.Length == 0) path = "/index.html";
            if (path.IndexOf("..", StringComparison.Ordinal) >= 0) return Reply.Text(404, "Not Found");

            byte[] bytes = Embedded.Read("web" + path);
            if (bytes == null) return Reply.Text(404, "Not Found");

            string type;
            if (!ContentTypes.TryGetValue(Path.GetExtension(path), out type)) type = "application/octet-stream";

            Reply reply = new Reply();
            reply.Status = 200;
            reply.Reason = "OK";
            reply.ContentType = type;
            reply.Body = bytes;
            return reply;
        }
    }
}
