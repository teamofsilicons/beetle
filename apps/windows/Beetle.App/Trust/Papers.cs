using System.Runtime.InteropServices;
using Beetle.App.Sys;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace Beetle.App.Views;

/// <summary>
/// The pages Beetle's terms, rules and privacy are on, in a small window in front of what they are read for: nobody leaves the step
/// they are at. They are pages anybody can read, and nobody is signed in there. Where this PC can't show one, or it leads
/// somewhere else, the browser does.
/// </summary>
public sealed class Papers : Window
{
    private static Papers? _now;
    private readonly WebView2 _web = new() { DefaultBackgroundColor = System.Drawing.Color.White };
    private readonly Grid _stage = new();
    private readonly string _beetle = Here.Api.Base;
    private bool _gone;

    /// <param name="to">"/terms", a whole address, or an address for emails.</param>
    public static void Open(string to)
    {
        if (to.StartsWith("mailto:", StringComparison.Ordinal)) { Web.Open(to); return; }
        var at = Here.Api.Url(to).AbsoluteUri;
        if (!OpenLinks.SameOrigin(at, Here.Api.Base) || !WebParts.There) { Web.Open(at); return; }
        if (_now is { } had && had._beetle != Here.Api.Base) had.Close();
        if (_now is null) { _now = new Papers(); _now.Show(); }
        _now.Activate();
        _ = _now.Read(at);
    }
    public static void Away() => _now?.Close();

    private Papers()
    {
        (Title, Icon, Owner, ShowInTaskbar, WindowStartupLocation) = ("Beetle", Here.Shell.Icon, Here.Shell, false, WindowStartupLocation.CenterOwner);
        (Width, Height, MinWidth, MinHeight, Background, UseLayoutRounding) = (780, 720, 380, 320, Skin.White, true);
        _stage.Children.Add(new Dots().At(HorizontalAlignment.Center, VerticalAlignment.Center));
        _stage.Children.Add(_web.Called("Page").Id("paper"));
        Content = _stage;
        SourceInitialized += (_, _) => Native.Frame(this, 0xFFFFFF);
        PreviewKeyDown += (_, e) => { if (e.Key == Key.Escape || e.Key == Key.W && Keyboard.Modifiers == ModifierKeys.Control) { e.Handled = true; Close(); } };
        Closed += (_, _) => { _gone = true; _now = null; try { _web.Dispose(); } catch (Exception e) when (e is COMException or InvalidOperationException) { } };
    }

    private async Task Read(string at)
    {
        try
        {
            if (_web.CoreWebView2 is null)
            {
                var env = await WebParts.Ready(Here.Hub.Places.Web);
                if (_gone) return;
                await _web.EnsureCoreWebView2Async(env, WebParts.Alone(env));
                if (_gone) return;
                var web = _web.CoreWebView2!;
                WebParts.Plain(web, _beetle);
                web.NavigationStarting += (_, e) => { if (OpenLinks.SameOrigin(e.Uri, _beetle)) return; e.Cancel = true; if (e.IsUserInitiated) Web.Open(e.Uri); };
                web.NewWindowRequested += (_, e) => { e.Handled = true; if (OpenLinks.SameOrigin(e.Uri, _beetle)) web.Navigate(e.Uri); else if (e.IsUserInitiated) Web.Open(e.Uri); };
                web.DocumentTitleChanged += (_, _) => Title = web.DocumentTitle.OrNull() ?? "Beetle";
            }
            _web.CoreWebView2!.Navigate(at);
        }
        catch (Exception e) when (e is COMException or WebView2RuntimeNotFoundException or InvalidOperationException or IOException or UnauthorizedAccessException or ArgumentException)
        {
            if (_gone) return;
            WebParts.Ended();
            Close();
            Web.Open(at);
        }
    }
}
