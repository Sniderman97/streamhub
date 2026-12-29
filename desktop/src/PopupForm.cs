using System;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace StreamHub
{
    /// <summary>
    /// A small window for when a streaming service opens one itself, which is nearly always
    /// a sign-in ("Continue with Google", a payment check and so on). It closes when the
    /// page asks to, or with the player.
    /// </summary>
    internal sealed class PopupForm : Form
    {
        private readonly WebView2 view = new WebView2();

        public PopupForm(Icon icon, Size size)
        {
            Text = "StreamHub";
            Icon = icon;
            ClientSize = size;
            MinimizeBox = false;
            ShowInTaskbar = false;
            AutoScaleMode = AutoScaleMode.None;
            StartPosition = FormStartPosition.CenterParent;
            BackColor = Color.FromArgb(5, 5, 11);

            view.Dock = DockStyle.Fill;
            view.DefaultBackgroundColor = Color.White;
            Controls.Add(view);
        }

        /// <summary>Gets the page ready and returns it, so the service can load what it wanted into it.</summary>
        public async Task<CoreWebView2> StartAsync(CoreWebView2Environment environment, Action<CoreWebView2> configure)
        {
            await view.EnsureCoreWebView2Async(environment);
            CoreWebView2 core = view.CoreWebView2;
            configure(core);

            core.DocumentTitleChanged += delegate
            {
                string title = core.DocumentTitle;
                Text = string.IsNullOrEmpty(title) || title.IndexOf("://", StringComparison.Ordinal) >= 0 ? "StreamHub" : title;
            };
            core.WindowCloseRequested += delegate { Close(); };
            // Anything this window opens in turn just replaces what it shows.
            core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e)
            {
                e.Handled = true;
                Uri target = Shell.WebAddress(e.Uri);
                if (target != null && !target.IsLoopback) core.Navigate(target.AbsoluteUri);
            };
            return core;
        }
    }
}
