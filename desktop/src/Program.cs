using System;
using System.Diagnostics;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

// This project is compiled with the C# compiler that ships with Windows (C# 5), so that
// building it needs nothing installed. That means no string interpolation, no "?." and
// no expression-bodied members in these files.

namespace StreamHub
{
    internal static class Program
    {
        /// <summary>Set by the window when the person asks to restart (to install an update now).</summary>
        internal static bool RestartRequested;

        /// <summary>Why a downloaded update couldn't be installed at start-up, for the Settings screen.</summary>
        internal static string UpdateProblem;

        internal static Version Version
        {
            get { return typeof(Program).Assembly.GetName().Version; }
        }

        [STAThread]
        private static int Main(string[] args)
        {
            // The WebView2 assemblies travel inside this exe. Hook them up before the runtime
            // compiles any method that mentions a WebView2 type (hence the separate Run).
            AppDomain.CurrentDomain.AssemblyResolve += Embedded.ResolveAssembly;
            return Run(args);
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static int Run(string[] args)
        {
            Options options = Options.Parse(args);
            string exe = Application.ExecutablePath;
            bool relaunch;

            bool first;
            Mutex mutex = new Mutex(true, "StreamHub.Running." + options.InstanceKey, out first);
            try
            {
                if (!first)
                {
                    // Already open: bring that window forward instead of starting a second one.
                    SingleInstance.Signal(options.InstanceKey);
                    return 0;
                }

                Log.Init(options.DataDir);
                Log.Info("StreamHub " + Application.ProductVersion + " starting");

                Updater.CleanUp(exe);
                relaunch = InstallUpdate(options, exe);
                if (!relaunch)
                {
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
                    Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs e)
                    {
                        Log.Error("Unhandled", e.Exception);
                    };
                    Application.Run(new MainForm(options));

                    // "Restart now" from Settings: put the update in place on the way out.
                    relaunch = RestartRequested;
                    if (relaunch) InstallUpdate(options, exe);
                }
            }
            finally
            {
                if (first) mutex.ReleaseMutex();
                mutex.Dispose();
            }

            // Only now, with the "already running" marker released, can the next copy start.
            if (relaunch) Process.Start(exe, CommandLine(args));
            return 0;
        }

        /// <summary>
        /// If a newer, verified version is waiting in the data folder, swap this program file
        /// for it. True when the swap happened and the new file should now be started.
        /// </summary>
        private static bool InstallUpdate(Options options, string exe)
        {
            try
            {
                string pending = Updater.PendingFor(
                    options.DataDir, BuildInfo.UpdateKeyModulus, BuildInfo.UpdateKeyExponent, Version);
                if (pending == null) return false;

                Version next = Updater.FileVersion(pending);
                Updater.Install(pending, exe);
                Log.Info("Installed update " + next);
                return true;
            }
            catch (Exception error)
            {
                // Typically a folder this account can't write to. Keep running the current version.
                Log.Error("Install update", error);
                UpdateProblem = "A newer version is downloaded, but StreamHub couldn't replace itself where it is saved. "
                    + "Move StreamHub.exe to a folder you can change, such as your Desktop or Documents.";
                return false;
            }
        }

        private static string CommandLine(string[] args)
        {
            StringBuilder line = new StringBuilder();
            foreach (string arg in args)
            {
                if (line.Length > 0) line.Append(' ');
                line.Append('"').Append(arg.Replace("\"", "\\\"")).Append('"');
            }
            return line.ToString();
        }
    }

    /// <summary>One StreamHub window per data folder; a second launch just activates the first.</summary>
    internal static class SingleInstance
    {
        [DllImport("user32.dll")]
        private static extern bool AllowSetForegroundWindow(int processId);

        private static string Name(string key)
        {
            return "StreamHub.Activate." + key;
        }

        public static void Listen(string key, Action onActivate)
        {
            EventWaitHandle handle = new EventWaitHandle(false, EventResetMode.AutoReset, Name(key));
            Thread thread = new Thread(delegate()
            {
                while (true)
                {
                    handle.WaitOne();
                    try { onActivate(); }
                    catch (Exception) { /* the window is closing */ }
                }
            });
            thread.IsBackground = true;
            thread.Start();
        }

        public static void Signal(string key)
        {
            EventWaitHandle handle;
            if (!EventWaitHandle.TryOpenExisting(Name(key), out handle)) return;
            AllowSetForegroundWindow(-1); // let the running copy take the foreground
            handle.Set();
            handle.Dispose();
        }
    }
}
