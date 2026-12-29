using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace StreamHub
{
    /// <summary>Command-line switches. None are needed for normal use.</summary>
    internal sealed class Options
    {
        /// <summary>Where this copy keeps its profile (sign-ins, list, settings) and log.</summary>
        public string DataDir;

        /// <summary>--dev: load the hub from the Vite dev server instead of the built-in copy.</summary>
        public string DevUrl;

        /// <summary>--debug-port=N: expose the Chromium debugging port (testing only).</summary>
        public int DebugPort;

        /// <summary>
        /// --update-feed=http://127.0.0.1:N: look for updates on this computer instead of
        /// GitHub (testing only). Updates from it still have to carry the publisher's signature.
        /// </summary>
        public string UpdateFeed;

        public bool Diagnostics
        {
            get { return DevUrl != null || DebugPort > 0; }
        }

        private static string LocalAddress(string value)
        {
            Uri uri;
            value = value.TrimEnd('/');
            if (!Uri.TryCreate(value, UriKind.Absolute, out uri)) return null;
            return uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback ? uri.GetLeftPart(UriPartial.Authority) : null;
        }

        public string InstanceKey
        {
            get
            {
                using (SHA1 sha = SHA1.Create())
                {
                    byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(DataDir.ToLowerInvariant()));
                    return BitConverter.ToString(hash, 0, 8).Replace("-", "");
                }
            }
        }

        public static Options Parse(string[] args)
        {
            Options options = new Options();
            options.DataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "StreamHub");

            foreach (string arg in args)
            {
                if (arg == "--dev")
                {
                    options.DevUrl = HubContent.Origin;
                }
                else if (arg.StartsWith("--dev=", StringComparison.Ordinal))
                {
                    // Only ever a server on this machine: the hub page can ask the app to do things.
                    options.DevUrl = LocalAddress(arg.Substring("--dev=".Length));
                }
                else if (arg.StartsWith("--update-feed=", StringComparison.Ordinal))
                {
                    options.UpdateFeed = LocalAddress(arg.Substring("--update-feed=".Length));
                }
                else if (arg.StartsWith("--debug-port=", StringComparison.Ordinal))
                {
                    int port;
                    if (int.TryParse(arg.Substring("--debug-port=".Length), out port) && port >= 1024 && port <= 65535)
                    {
                        options.DebugPort = port;
                    }
                }
                else if (arg.StartsWith("--data-dir=", StringComparison.Ordinal))
                {
                    options.DataDir = Path.GetFullPath(arg.Substring("--data-dir=".Length));
                }
            }

            Directory.CreateDirectory(options.DataDir);
            return options;
        }
    }

    /// <summary>A small log next to the profile, for working out what went wrong. Never holds sign-in tokens.</summary>
    internal static class Log
    {
        private const long MaxBytes = 512 * 1024;
        private static readonly object Gate = new object();
        private static string path;

        public static void Init(string dataDir)
        {
            path = Path.Combine(dataDir, "streamhub.log");
            try
            {
                FileInfo info = new FileInfo(path);
                if (info.Exists && info.Length > MaxBytes) info.Delete();
            }
            catch (Exception)
            {
                /* logging is best effort */
            }
        }

        public static void Info(string message)
        {
            Write("info", message);
        }

        public static void Error(string where, Exception error)
        {
            Write("error", where + ": " + error);
        }

        private static void Write(string level, string message)
        {
            if (path == null) return;
            try
            {
                lock (Gate)
                {
                    File.AppendAllText(path,
                        DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " [" + level + "] " + message + Environment.NewLine);
                }
            }
            catch (Exception)
            {
                /* logging is best effort */
            }
        }
    }

    /// <summary>Files built into the exe: the hub's web pages, the WebView2 libraries and the icon.</summary>
    internal static class Embedded
    {
        private static readonly Assembly Self = typeof(Embedded).Assembly;
        private static readonly Dictionary<string, Assembly> Loaded = new Dictionary<string, Assembly>();

        /// <summary>The bytes of a built-in file, or null when there is none by that name.</summary>
        public static byte[] Read(string name)
        {
            using (Stream stream = Self.GetManifestResourceStream(name))
            {
                if (stream == null) return null;
                byte[] bytes = new byte[stream.Length];
                int read = 0;
                while (read < bytes.Length)
                {
                    int n = stream.Read(bytes, read, bytes.Length - read);
                    if (n <= 0) break;
                    read += n;
                }
                return bytes;
            }
        }

        public static Stream Open(string name)
        {
            return Self.GetManifestResourceStream(name);
        }

        /// <summary>Supplies the WebView2 .NET libraries from inside the exe.</summary>
        public static Assembly ResolveAssembly(object sender, ResolveEventArgs e)
        {
            string name = new AssemblyName(e.Name).Name;
            lock (Loaded)
            {
                Assembly assembly;
                if (Loaded.TryGetValue(name, out assembly)) return assembly;
                byte[] bytes = Read("lib/" + name + ".dll");
                if (bytes == null) return null;
                assembly = Assembly.Load(bytes);
                Loaded[name] = assembly;
                return assembly;
            }
        }

        /// <summary>
        /// WebView2's native loader has to be a real file. Writes it under the data folder
        /// (once per version) and returns the folder it is in.
        /// </summary>
        public static string ExtractLoader(string dataDir)
        {
            byte[] bytes = Read("native/WebView2Loader.dll");
            if (bytes == null) throw new InvalidOperationException("WebView2Loader.dll is missing from this build.");

            string tag;
            using (SHA256 sha = SHA256.Create())
            {
                tag = BitConverter.ToString(sha.ComputeHash(bytes), 0, 6).Replace("-", "").ToLowerInvariant();
            }

            string folder = Path.Combine(dataDir, "runtime", tag);
            string file = Path.Combine(folder, "WebView2Loader.dll");
            FileInfo existing = new FileInfo(file);
            if (existing.Exists && existing.Length == bytes.Length) return folder;

            Directory.CreateDirectory(folder);
            string temp = file + "." + Process.GetCurrentProcess().Id + ".tmp";
            File.WriteAllBytes(temp, bytes);
            try
            {
                if (File.Exists(file)) File.Delete(file);
                File.Move(temp, file);
            }
            catch (IOException)
            {
                // Another copy got there first; use its file.
                try { File.Delete(temp); }
                catch (IOException) { /* leave the stray temp file */ }
                if (!File.Exists(file)) throw;
            }
            return folder;
        }
    }

    internal static class Json
    {
        public static Dictionary<string, object> ParseObject(string json)
        {
            return ParseObject(json, 64 * 1024);
        }

        /// <summary>The JSON object in `json`, or null if it isn't one or is longer than `maxLength`.</summary>
        public static Dictionary<string, object> ParseObject(string json, int maxLength)
        {
            if (string.IsNullOrEmpty(json) || json.Length > maxLength) return null;
            try
            {
                return new JavaScriptSerializer().DeserializeObject(json) as Dictionary<string, object>;
            }
            catch (Exception)
            {
                return null;
            }
        }

        public static string Write(object value)
        {
            return new JavaScriptSerializer().Serialize(value);
        }

        public static string Text(Dictionary<string, object> source, string key)
        {
            object value;
            if (source == null || !source.TryGetValue(key, out value)) return null;
            return value as string;
        }

        public static bool Flag(Dictionary<string, object> source, string key)
        {
            object value;
            return source != null && source.TryGetValue(key, out value) && value is bool && (bool)value;
        }
    }

    internal static class Shell
    {
        /// <summary>A web address worth opening: absolute, and http or https only.</summary>
        public static Uri WebAddress(string url)
        {
            Uri uri;
            if (string.IsNullOrEmpty(url) || url.Length > 4096) return null;
            if (!Uri.TryCreate(url, UriKind.Absolute, out uri)) return null;
            if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) return null;
            return uri;
        }

        /// <summary>Opens a web page in the person's own browser. Anything that isn't a web address is ignored.</summary>
        public static bool OpenInBrowser(string url)
        {
            Uri uri = WebAddress(url);
            if (uri == null) return false;
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(uri.AbsoluteUri);
                info.UseShellExecute = true;
                Process.Start(info);
                return true;
            }
            catch (Exception error)
            {
                Log.Error("OpenInBrowser", error);
                return false;
            }
        }
    }
}
