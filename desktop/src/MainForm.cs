using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace StreamHub
{
    /// <summary>
    /// The StreamHub window. It holds two web views that share one private profile:
    ///
    ///   the hub     - StreamHub's own pages, served from inside the exe. The only view
    ///                 that can talk to this app.
    ///   the player  - a streaming service's website, shown over the hub with a slim bar
    ///                 on top. It is an ordinary web page with no access to the app.
    /// </summary>
    internal sealed class MainForm : Form
    {
        private const int WM_DPICHANGED = 0x02E0;
        private const int SW_RESTORE = 9;
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        private const int DWMWA_CAPTION_COLOR = 35;
        private const int MaxPopups = 4;
        private const int MaxAutoReloads = 3;

        private static readonly Color Background = Color.FromArgb(5, 5, 11);
        private static readonly Color BarColor = Color.FromArgb(12, 11, 24);
        private static readonly Color BarHover = Color.FromArgb(40, 34, 78);
        private static readonly Color BarPressed = Color.FromArgb(58, 48, 112);
        private static readonly Color TextColor = Color.FromArgb(236, 233, 255);
        private static readonly Color MutedText = Color.FromArgb(168, 162, 208);

        private static readonly string[] EditMenuItems = { "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll", "undo", "redo" };

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

        [DllImport("user32.dll")]
        private static extern uint GetDpiForWindow(IntPtr window);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr window, int command);

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        private readonly Options options;
        private readonly string hubUrl;
        private readonly HubContent content = new HubContent();
        private readonly GoogleSignIn google = new GoogleSignIn();
        private readonly Updater updater;
        private readonly Timer updateTimer = new Timer();
        private readonly List<PopupForm> popups = new List<PopupForm>();
        private bool autoUpdate;

        private readonly WebView2 hubView;
        private readonly Panel playerPanel;
        private readonly Panel playerBar;
        private readonly Label playerTitle;
        private readonly Button homeButton;
        private readonly Button backButton;
        private readonly Button reloadButton;
        private readonly Button browserButton;

        private CoreWebView2Environment environment;
        private WebView2 playerView;
        private Task playerReady;

        private float scale = 1f;
        private Font barFont;
        private Font barStrongFont;

        private string playerService = "";
        private string playerFallbackTitle = "";
        private bool forgetHistory;
        private int autoReloads;

        private bool fullscreen;
        private FormBorderStyle savedBorder;
        private FormWindowState savedState;
        private Rectangle savedBounds;

        public MainForm(Options options)
        {
            this.options = options;
            hubUrl = options.DevUrl ?? HubContent.Origin;

            updater = new Updater(
                options.DataDir, BuildInfo.UpdateRepository, BuildInfo.UpdateKeyModulus, BuildInfo.UpdateKeyExponent,
                Program.Version, options.UpdateFeed);
            updater.Changed += delegate(Updater.Status status) { Notify("update-status", UpdateStatus(status)); };
            // While the app stays open, look again a few times a day.
            updateTimer.Interval = 6 * 60 * 60 * 1000;
            updateTimer.Tick += delegate { CheckForUpdates(); };

            Text = "StreamHub";
            BackColor = Background;
            AutoScaleMode = AutoScaleMode.None;
            StartPosition = FormStartPosition.Manual;
            using (Stream icon = Embedded.Open("app.ico"))
            {
                if (icon != null) Icon = new Icon(icon, 64, 64);
            }

            hubView = new WebView2();
            hubView.Dock = DockStyle.Fill;
            hubView.DefaultBackgroundColor = Background;

            homeButton = BarButton("\u2190  StreamHub", delegate { ClosePlayer(); });
            backButton = BarButton("Back", delegate { PlayerCommand("back"); });
            reloadButton = BarButton("Reload", delegate { PlayerCommand("reload"); });
            browserButton = BarButton("Open in my browser", delegate { PlayerCommand("browser"); });
            backButton.Visible = false;

            playerTitle = new Label();
            playerTitle.Dock = DockStyle.Fill;
            playerTitle.AutoEllipsis = true;
            playerTitle.UseMnemonic = false;
            playerTitle.TextAlign = ContentAlignment.MiddleLeft;
            playerTitle.ForeColor = MutedText;
            playerTitle.BackColor = BarColor;

            FlowLayoutPanel left = BarGroup(DockStyle.Left, homeButton, backButton, reloadButton);
            FlowLayoutPanel right = BarGroup(DockStyle.Right, browserButton);

            // Docking works from the back of the list forward, so the label that fills the
            // leftover space goes in first.
            playerBar = new Panel();
            playerBar.Dock = DockStyle.Top;
            playerBar.BackColor = BarColor;
            playerBar.Controls.Add(playerTitle);
            playerBar.Controls.Add(left);
            playerBar.Controls.Add(right);

            playerPanel = new Panel();
            playerPanel.Dock = DockStyle.Fill;
            playerPanel.BackColor = Background;
            playerPanel.Visible = false;
            playerPanel.Controls.Add(playerBar);

            Controls.Add(hubView);
            Controls.Add(playerPanel);

            using (Graphics graphics = Graphics.FromHwnd(IntPtr.Zero))
            {
                ApplyScale(graphics.DpiX / 96f);
            }
            RestoreWindow();
        }

        // ---------------------------------------------------------------- start-up

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            // Dark title bar that blends into the app (Windows 11; harmlessly ignored on older builds).
            int on = 1;
            DwmSetWindowAttribute(Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, ref on, sizeof(int));
            int caption = Background.R | (Background.G << 8) | (Background.B << 16);
            DwmSetWindowAttribute(Handle, DWMWA_CAPTION_COLOR, ref caption, sizeof(int));
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            float actual = WindowScale();
            if (Math.Abs(actual - scale) > 0.01f) ApplyScale(actual);

            SingleInstance.Listen(options.InstanceKey, delegate
            {
                BeginInvoke(new Action(BringForward));
            });
            Start();
        }

        private async void Start()
        {
            try
            {
                CoreWebView2Environment.SetLoaderDllFolderPath(Embedded.ExtractLoader(options.DataDir));

                CoreWebView2EnvironmentOptions environmentOptions = new CoreWebView2EnvironmentOptions();
                if (options.DebugPort > 0)
                {
                    environmentOptions.AdditionalBrowserArguments =
                        "--remote-debugging-port=" + options.DebugPort + " --remote-allow-origins=*";
                }
                environment = await CoreWebView2Environment.CreateAsync(
                    null, Path.Combine(options.DataDir, "profile"), environmentOptions);
                Log.Info("WebView2 runtime " + environment.BrowserVersionString);

                await hubView.EnsureCoreWebView2Async(environment);
                ConfigureHub(hubView.CoreWebView2);
                hubView.CoreWebView2.Navigate(hubUrl + "/");
            }
            catch (WebView2RuntimeNotFoundException)
            {
                DialogResult answer = MessageBox.Show(this,
                    "StreamHub needs Microsoft Edge WebView2, which comes with Windows 11 and most Windows 10 PCs but is missing here.\n\n" +
                    "Open Microsoft's download page now?",
                    "StreamHub", MessageBoxButtons.OKCancel, MessageBoxIcon.Information);
                if (answer == DialogResult.OK) Shell.OpenInBrowser("https://go.microsoft.com/fwlink/p/?LinkId=2124703");
                Close();
            }
            catch (Exception error)
            {
                Log.Error("Start", error);
                MessageBox.Show(this,
                    "StreamHub couldn't start.\n\n" + error.Message + "\n\nDetails are in:\n" + Path.Combine(options.DataDir, "streamhub.log"),
                    "StreamHub", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }

        // --------------------------------------------------------------------- hub

        private void ConfigureHub(CoreWebView2 core)
        {
            CoreWebView2Settings settings = core.Settings;
            settings.AreHostObjectsAllowed = false;
            settings.IsStatusBarEnabled = false;
            settings.AreDevToolsEnabled = options.Diagnostics;
            settings.AreBrowserAcceleratorKeysEnabled = options.Diagnostics;
            // The hub's own fields hold API keys; don't offer to remember or autofill them.
            settings.IsPasswordAutosaveEnabled = false;
            settings.IsGeneralAutofillEnabled = false;

            Optional(delegate { core.Profile.PreferredColorScheme = CoreWebView2PreferredColorScheme.Dark; });

            if (options.DevUrl == null)
            {
                // Serve the hub from inside the exe (with --dev, a dev server does it instead).
                core.AddWebResourceRequestedFilter(
                    HubContent.Origin + "/*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
                core.WebResourceRequested += OnHubRequest;
            }

            core.WebMessageReceived += OnHubMessage;

            // The hub view only ever shows the hub. Anything else it tries to open is a link
            // out (the TMDB site, "Open on YouTube"...) and belongs in the person's browser.
            core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e)
            {
                if (IsHubUrl(e.Uri)) return;
                e.Cancel = true;
                Shell.OpenInBrowser(e.Uri);
            };
            core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e)
            {
                e.Handled = true;
                Shell.OpenInBrowser(e.Uri);
            };

            core.DownloadStarting += delegate(object sender, CoreWebView2DownloadStartingEventArgs e) { e.Cancel = true; };
            core.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs e)
            {
                e.State = CoreWebView2PermissionState.Deny;
            };
            core.ContainsFullScreenElementChanged += delegate { SetFullscreen(core.ContainsFullScreenElement); };
            core.ProcessFailed += OnProcessFailed;

            if (!options.Diagnostics)
            {
                // Right-click: just the editing commands, and only in text fields.
                core.ContextMenuRequested += delegate(object sender, CoreWebView2ContextMenuRequestedEventArgs e)
                {
                    if (!e.ContextMenuTarget.IsEditable)
                    {
                        e.Handled = true;
                        return;
                    }
                    IList<CoreWebView2ContextMenuItem> items = e.MenuItems;
                    for (int i = items.Count - 1; i >= 0; i--)
                    {
                        if (Array.IndexOf(EditMenuItems, items[i].Name) < 0) items.RemoveAt(i);
                    }
                };
            }
        }

        private bool IsHubUrl(string url)
        {
            return url == hubUrl || (url != null && url.StartsWith(hubUrl + "/", StringComparison.Ordinal));
        }

        private async void OnHubRequest(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            CoreWebView2Deferral deferral = e.GetDeferral();
            try
            {
                HubContent.Reply reply = await content.AnswerAsync(e.Request.Method, e.Request.Uri);
                e.Response = environment.CreateWebResourceResponse(
                    new MemoryStream(reply.Body), reply.Status, reply.Reason, reply.Headers);
            }
            catch (Exception error)
            {
                Log.Error("Hub request", error);
            }
            finally
            {
                deferral.Complete();
            }
        }

        /// <summary>Requests from the hub page. See src/lib/desktop.ts for the other end.</summary>
        private void OnHubMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!IsHubUrl(e.Source)) return;

            Dictionary<string, object> message = Json.ParseObject(e.WebMessageAsJson);
            string type = Json.Text(message, "type");
            if (type == "open-title")
            {
                OpenPlayer(Json.Text(message, "url"), Json.Text(message, "service"), Json.Text(message, "title"));
            }
            else if (type == "google-sign-in")
            {
                SignInWithGoogle(Json.Text(message, "id"), Json.Text(message, "clientId"), Json.Text(message, "scope"));
            }
            else if (type == "hello" || type == "set-auto-update")
            {
                // The hub tells us on start-up, and whenever the switch in Settings changes.
                autoUpdate = Json.Flag(message, "autoUpdate");
                updateTimer.Enabled = autoUpdate && updater.Available;
                if (type == "hello" && updateTimer.Enabled) CheckForUpdates();
            }
            else if (type == "app-info")
            {
                Reply(Json.Text(message, "id"), AppInfo(), null);
            }
            else if (type == "check-for-updates")
            {
                CheckForUpdates();
            }
            else if (type == "restart")
            {
                Program.RestartRequested = true;
                Close();
            }
        }

        private async void CheckForUpdates()
        {
            await updater.CheckAsync();
        }

        private Dictionary<string, object> AppInfo()
        {
            Dictionary<string, object> info = new Dictionary<string, object>();
            info["version"] = Application.ProductVersion;
            info["updates"] = updater.Available;
            info["releasesPage"] = updater.ReleasesPage;
            info["problem"] = Program.UpdateProblem;
            info["status"] = UpdateStatus(updater.Current);
            return info;
        }

        private static Dictionary<string, object> UpdateStatus(Updater.Status status)
        {
            Dictionary<string, object> data = new Dictionary<string, object>();
            data["state"] = status.State;
            data["version"] = status.Version;
            data["detail"] = status.Detail;
            return data;
        }

        /// <summary>Answers a request the hub is waiting on.</summary>
        private void Reply(string id, Dictionary<string, object> data, string error)
        {
            if (string.IsNullOrEmpty(id) || id.Length > 64) return;
            if (IsDisposed || hubView.CoreWebView2 == null) return;

            Dictionary<string, object> reply = new Dictionary<string, object>();
            reply["type"] = "reply";
            reply["id"] = id;
            reply["ok"] = error == null;
            if (error == null) reply["data"] = data;
            else reply["error"] = error;
            hubView.CoreWebView2.PostWebMessageAsJson(Json.Write(reply));
        }

        /// <summary>Tells the hub something happened that it didn't ask about.</summary>
        private void Notify(string name, Dictionary<string, object> data)
        {
            if (IsDisposed || hubView.CoreWebView2 == null) return;

            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "event";
            message["name"] = name;
            message["data"] = data;
            hubView.CoreWebView2.PostWebMessageAsJson(Json.Write(message));
        }

        private async void SignInWithGoogle(string id, string clientId, string scope)
        {
            GoogleSignIn.Result result;
            try
            {
                result = await google.StartAsync(clientId, scope);
            }
            catch (Exception error)
            {
                Log.Error("Google sign-in", error);
                result = GoogleSignIn.Result.Failed("Google sign-in failed.");
            }
            if (result.Error != null)
            {
                Reply(id, null, result.Error);
                return;
            }

            Dictionary<string, object> data = new Dictionary<string, object>();
            data["token"] = result.Token;
            data["expiresIn"] = result.ExpiresIn;
            Reply(id, data, null);
            if (!IsDisposed) BringForward();
        }

        // ------------------------------------------------------------------ player

        /// <summary>Shows a streaming service's page over the hub.</summary>
        private async void OpenPlayer(string url, string service, string title)
        {
            Uri target = Shell.WebAddress(url);
            if (target == null || target.IsLoopback) return;

            playerService = Tidy(service, 40);
            playerFallbackTitle = Tidy(title, 120);
            forgetHistory = true;
            backButton.Visible = false;
            ShowPlayerTitle();

            playerPanel.Visible = true;
            playerPanel.BringToFront();
            hubView.Visible = false;

            try
            {
                if (playerReady == null) playerReady = CreatePlayerAsync();
                await playerReady;
            }
            catch (Exception error)
            {
                // No in-app player on this PC: fall back to the regular browser.
                Log.Error("Player", error);
                playerReady = null;
                ClosePlayer();
                Shell.OpenInBrowser(target.AbsoluteUri);
                return;
            }

            if (!playerPanel.Visible) return; // closed again while it was starting
            playerView.CoreWebView2.Navigate(target.AbsoluteUri);
            playerView.Focus();
        }

        private async Task CreatePlayerAsync()
        {
            WebView2 view = new WebView2();
            view.Dock = DockStyle.Fill;
            view.DefaultBackgroundColor = Background;
            playerPanel.Controls.Add(view);
            view.BringToFront();

            await view.EnsureCoreWebView2Async(environment);
            CoreWebView2 core = view.CoreWebView2;
            ConfigureServicePage(core);

            core.NewWindowRequested += OnPlayerNewWindow;
            core.ContainsFullScreenElementChanged += delegate { SetFullscreen(core.ContainsFullScreenElement); };
            core.DocumentTitleChanged += delegate { ShowPlayerTitle(); };
            core.HistoryChanged += delegate { backButton.Visible = core.CanGoBack; };
            core.NavigationCompleted += delegate
            {
                if (!forgetHistory || core.Source == "about:blank") return;
                // "Back" should stay inside this visit, not return to the last thing watched.
                forgetHistory = false;
                Optional(delegate { core.CallDevToolsProtocolMethodAsync("Page.resetNavigationHistory", "{}"); });
                backButton.Visible = false;
            };
            core.ProcessFailed += OnProcessFailed;

            playerView = view;
        }

        /// <summary>
        /// Settings for any page that isn't ours (the player and the sign-in windows it opens):
        /// a plain web page, cut off from the app, that can't launch other programs or save files.
        /// </summary>
        private void ConfigureServicePage(CoreWebView2 core)
        {
            CoreWebView2Settings settings = core.Settings;
            settings.IsWebMessageEnabled = false;
            settings.AreHostObjectsAllowed = false;
            settings.IsStatusBarEnabled = false;
            settings.AreDevToolsEnabled = options.Diagnostics;
            // Like a browser: offer to remember service passwords, and ask each time.
            settings.IsPasswordAutosaveEnabled = true;

            core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e)
            {
                if (e.Uri == "about:blank") return;
                Uri uri = Shell.WebAddress(e.Uri);
                if (uri == null || uri.IsLoopback) e.Cancel = true;
            };
            core.DownloadStarting += delegate(object sender, CoreWebView2DownloadStartingEventArgs e) { e.Cancel = true; };
            core.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs e)
            {
                // Streaming needs none of these; say no without bothering the person.
                switch (e.PermissionKind)
                {
                    case CoreWebView2PermissionKind.Notifications:
                    case CoreWebView2PermissionKind.Geolocation:
                    case CoreWebView2PermissionKind.Camera:
                    case CoreWebView2PermissionKind.Microphone:
                    case CoreWebView2PermissionKind.OtherSensors:
                    case CoreWebView2PermissionKind.MultipleAutomaticDownloads:
                    case CoreWebView2PermissionKind.FileReadWrite:
                    case CoreWebView2PermissionKind.LocalFonts:
                    case CoreWebView2PermissionKind.MidiSystemExclusiveMessages:
                    case CoreWebView2PermissionKind.WindowManagement:
                        e.State = CoreWebView2PermissionState.Deny;
                        break;
                }
            };
            // Never hand off to an installed app (nflx://, disneyplus:// and the like).
            Optional(delegate
            {
                core.LaunchingExternalUriScheme += delegate(object sender, CoreWebView2LaunchingExternalUriSchemeEventArgs e)
                {
                    e.Cancel = true;
                };
            });
        }

        /// <summary>A service page wants another window, usually for signing in. Give it a small one.</summary>
        private async void OnPlayerNewWindow(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            if (!e.IsUserInitiated || popups.Count >= MaxPopups) return; // pop-ups nobody asked for

            CoreWebView2Deferral deferral = e.GetDeferral();
            try
            {
                Size size = new Size(Px(520), Px(700));
                CoreWebView2WindowFeatures features = e.WindowFeatures;
                if (features != null && features.HasSize)
                {
                    size = new Size(
                        Math.Max(Px(360), Math.Min(Px(1200), Px((int)features.Width))),
                        Math.Max(Px(400), Math.Min(Px(900), Px((int)features.Height))));
                }

                PopupForm popup = new PopupForm(Icon, size);
                popups.Add(popup);
                popup.FormClosed += delegate { popups.Remove(popup); };
                e.NewWindow = await popup.StartAsync(environment, ConfigureServicePage);
                popup.Show(this);
            }
            catch (Exception error)
            {
                Log.Error("Pop-up", error);
            }
            finally
            {
                deferral.Complete();
            }
        }

        private void PlayerCommand(string command)
        {
            if (playerView == null || playerView.CoreWebView2 == null) return;
            CoreWebView2 core = playerView.CoreWebView2;
            if (command == "back")
            {
                if (core.CanGoBack) core.GoBack();
            }
            else if (command == "reload")
            {
                core.Reload();
            }
            else if (command == "browser")
            {
                // Hand this page to the regular browser and go back to the hub.
                string page = core.Source;
                ClosePlayer();
                Shell.OpenInBrowser(page);
                return;
            }
            playerView.Focus();
        }

        private void ClosePlayer()
        {
            SetFullscreen(false);
            hubView.Visible = true;
            playerPanel.Visible = false;
            // Leaving the page is what stops the video.
            if (playerView != null && playerView.CoreWebView2 != null) playerView.CoreWebView2.Navigate("about:blank");
            foreach (PopupForm popup in popups.ToArray()) popup.Close();
            Text = "StreamHub";
            hubView.Focus();
        }

        private void ShowPlayerTitle()
        {
            string page = "";
            if (playerView != null && playerView.CoreWebView2 != null) page = playerView.CoreWebView2.DocumentTitle ?? "";
            // Until a page names itself, its "title" is just its address; show what the hub called it.
            if (page.Length == 0 || page == "about:blank" || page.IndexOf("://", StringComparison.Ordinal) >= 0 || page.IndexOf('/') >= 0 && page.IndexOf(' ') < 0)
            {
                page = playerFallbackTitle;
            }

            bool named = playerService.Length > 0;
            bool repeats = named && page.IndexOf(playerService, StringComparison.OrdinalIgnoreCase) >= 0;
            playerTitle.Text = named && !repeats && page.Length > 0 ? playerService + "  \u00B7  " + page : (page.Length > 0 ? page : playerService);
            if (playerPanel.Visible) Text = named ? "StreamHub \u2014 " + playerService : "StreamHub";
        }

        private void OnProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            Log.Info("Web view process failed: " + e.ProcessFailedKind);
            if (e.ProcessFailedKind != CoreWebView2ProcessFailedKind.RenderProcessExited) return;
            if (++autoReloads > MaxAutoReloads) return; // don't loop on a page that keeps crashing
            CoreWebView2 core = sender as CoreWebView2;
            if (core != null) core.Reload();
        }

        // ------------------------------------------------------------------ window

        private void BringForward()
        {
            if (IsDisposed) return;
            if (WindowState == FormWindowState.Minimized) ShowWindow(Handle, SW_RESTORE);
            Activate();
        }

        /// <summary>A video went full screen (or left it): the window follows, without its bars.</summary>
        private void SetFullscreen(bool on)
        {
            if (on == fullscreen) return;
            fullscreen = on;
            if (on)
            {
                savedState = WindowState;
                savedBorder = FormBorderStyle;
                savedBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                playerBar.Visible = false;
                WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                Bounds = Screen.FromHandle(Handle).Bounds;
            }
            else
            {
                FormBorderStyle = savedBorder;
                Bounds = savedBounds;
                WindowState = savedState;
                playerBar.Visible = true;
            }
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_DPICHANGED)
            {
                // Moved to a screen with different scaling: take the size Windows suggests.
                RECT suggested = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
                if (!fullscreen)
                {
                    SetBounds(suggested.Left, suggested.Top, suggested.Right - suggested.Left, suggested.Bottom - suggested.Top);
                }
                ApplyScale(((long)m.WParam & 0xFFFF) / 96f);
                m.Result = IntPtr.Zero;
                return;
            }
            base.WndProc(ref m);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            SetFullscreen(false);
            SaveWindow();
            updateTimer.Stop();
            google.Cancel();
            base.OnFormClosing(e);
        }

        private float WindowScale()
        {
            try
            {
                uint dpi = GetDpiForWindow(Handle);
                if (dpi > 0) return dpi / 96f;
            }
            catch (EntryPointNotFoundException)
            {
                /* before Windows 10 1607 */
            }
            return scale;
        }

        private int Px(int units)
        {
            return (int)Math.Round(units * scale);
        }

        private void ApplyScale(float value)
        {
            scale = value;
            Font oldFont = barFont;
            Font oldStrong = barStrongFont;
            barFont = new Font("Segoe UI", 13f * scale, FontStyle.Regular, GraphicsUnit.Pixel);
            barStrongFont = new Font("Segoe UI Semibold", 13f * scale, FontStyle.Regular, GraphicsUnit.Pixel);

            int height = Px(44);
            playerBar.Height = height;
            playerTitle.Font = barFont;
            playerTitle.Padding = new Padding(Px(10), 0, Px(10), 0);
            foreach (Button button in new[] { homeButton, backButton, reloadButton, browserButton })
            {
                button.Font = button == homeButton ? barStrongFont : barFont;
                button.Padding = new Padding(Px(12), 0, Px(12), 0);
                button.MinimumSize = new Size(0, height);
            }
            MinimumSize = new Size(Px(720), Px(480));

            if (oldFont != null) oldFont.Dispose();
            if (oldStrong != null) oldStrong.Dispose();
        }

        private static Button BarButton(string text, EventHandler click)
        {
            Button button = new Button();
            button.Text = text;
            button.UseMnemonic = false;
            button.FlatStyle = FlatStyle.Flat;
            button.FlatAppearance.BorderSize = 0;
            button.FlatAppearance.MouseOverBackColor = BarHover;
            button.FlatAppearance.MouseDownBackColor = BarPressed;
            button.UseVisualStyleBackColor = false;
            button.BackColor = BarColor;
            button.ForeColor = TextColor;
            button.AutoSize = true;
            button.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            button.Margin = Padding.Empty;
            button.TabStop = false;
            button.Cursor = Cursors.Hand;
            button.Click += click;
            return button;
        }

        private static FlowLayoutPanel BarGroup(DockStyle dock, params Button[] buttons)
        {
            FlowLayoutPanel group = new FlowLayoutPanel();
            group.Dock = dock;
            group.AutoSize = true;
            group.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            group.WrapContents = false;
            group.Margin = Padding.Empty;
            group.Padding = Padding.Empty;
            group.BackColor = BarColor;
            group.Controls.AddRange(buttons);
            return group;
        }

        private static string Tidy(string text, int max)
        {
            if (text == null) return "";
            text = text.Replace('\r', ' ').Replace('\n', ' ').Trim();
            return text.Length > max ? text.Substring(0, max) : text;
        }

        /// <summary>For WebView2 features newer than the runtime on this PC: skip them quietly.</summary>
        private static void Optional(Action action)
        {
            try
            {
                action();
            }
            catch (Exception error)
            {
                Log.Info("Skipped an optional feature: " + error.Message);
            }
        }

        // --------------------------------------------------- remembered window size

        private string WindowFile
        {
            get { return Path.Combine(options.DataDir, "window.json"); }
        }

        private void RestoreWindow()
        {
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            Size size = new Size(Math.Min(Px(1320), area.Width), Math.Min(Px(840), area.Height));
            Bounds = new Rectangle(area.X + (area.Width - size.Width) / 2, area.Y + (area.Height - size.Height) / 2, size.Width, size.Height);

            try
            {
                if (!File.Exists(WindowFile)) return;
                Dictionary<string, object> saved = Json.ParseObject(File.ReadAllText(WindowFile));
                if (saved == null) return;
                Rectangle bounds = new Rectangle(
                    Convert.ToInt32(saved["x"]), Convert.ToInt32(saved["y"]),
                    Convert.ToInt32(saved["width"]), Convert.ToInt32(saved["height"]));

                // Only if it still lands on a screen (a monitor may have been unplugged).
                foreach (Screen screen in Screen.AllScreens)
                {
                    Rectangle visible = Rectangle.Intersect(screen.WorkingArea, bounds);
                    if (visible.Width >= 200 && visible.Height >= 100)
                    {
                        Bounds = bounds;
                        break;
                    }
                }
                if (Convert.ToBoolean(saved["maximized"])) WindowState = FormWindowState.Maximized;
            }
            catch (Exception)
            {
                /* a damaged file just means the default size */
            }
        }

        private void SaveWindow()
        {
            try
            {
                Rectangle bounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                Dictionary<string, object> state = new Dictionary<string, object>();
                state["x"] = bounds.X;
                state["y"] = bounds.Y;
                state["width"] = bounds.Width;
                state["height"] = bounds.Height;
                state["maximized"] = WindowState == FormWindowState.Maximized;
                File.WriteAllText(WindowFile, Json.Write(state));
            }
            catch (Exception)
            {
                /* not worth interrupting closing for */
            }
        }
    }
}
