using Microsoft.Web.WebView2.Core;

namespace Beetle.App.Sys;

/// <summary>
/// Windows' own web view (WebView2, made by Microsoft, kept up to date by Windows), for the one page Beetle shows in it:
/// its viewer of documents. Each window gets a store of its own, in private, that goes with it.
/// </summary>
public static class WebParts
{
    /// <summary>Microsoft's page to get it from.</summary>
    public const string GetIt = "https://developer.microsoft.com/microsoft-edge/webview2/consumer/";

    private static bool _there;
    private static Task<CoreWebView2Environment>? _made;

    /// <summary>Whether this PC has it. Asked again until it does: it may be put here while Beetle is open.</summary>
    public static bool There
    {
        get
        {
            if (_there) return true;
            Own();
            try { return _there = !CoreWebView2Environment.GetAvailableBrowserVersionString().IsBlank(); }
            catch (Exception e) when (e is WebView2RuntimeNotFoundException or DllNotFoundException or BadImageFormatException or System.Runtime.InteropServices.COMException) { return false; }
        }
    }

    /// <summary>
    /// Settings left in the account's environment can make every web view on the PC open a door to other programs
    /// (WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS), and a silicon's program may write there. Beetle takes none of them.
    /// </summary>
    private static void Own()
    {
        foreach (string name in Environment.GetEnvironmentVariables().Keys)
            if (name.StartsWith("WEBVIEW2_", StringComparison.OrdinalIgnoreCase) || name.StartsWith("COREWEBVIEW2_", StringComparison.OrdinalIgnoreCase)) Environment.SetEnvironmentVariable(name, null);
    }

    /// <summary>On the window's thread. Tried again when it failed, and made anew once its programs ended.</summary>
    public static async Task<CoreWebView2Environment> Ready(string folder)
    {
        Own();
        var mine = _made ??= Make();
        try { return await mine; } catch { if (_made == mine) _made = null; throw; }

        async Task<CoreWebView2Environment> Make()
        {
            // What it knows when it breaks may be somebody's document: that stays here.
            var env = await CoreWebView2Environment.CreateAsync(null, folder, new CoreWebView2EnvironmentOptions { IsCustomCrashReportingEnabled = true });
            env.BrowserProcessExited += (_, _) => _made = null;
            // Its programs have the document in memory: closed to silicons' programs like Beetle's own.
            env.ProcessInfosChanged += (_, _) =>
            {
                try { foreach (var p in env.GetProcessInfos()) Fence.CloseProgram(p.ProcessId); }
                catch (Exception e) when (e is System.Runtime.InteropServices.COMException or InvalidOperationException) { }    // all of them are gone
            };
            return env;
        }
    }

    /// <summary>Its programs ended by themselves: the next window starts them again.</summary>
    public static void Ended() => _made = null;

    /// <summary>A store that nothing was in before and nobody else uses. It is in memory, and its name goes with the window.</summary>
    public static CoreWebView2ControllerOptions Alone(CoreWebView2Environment env)
    {
        var o = env.CreateCoreWebView2ControllerOptions();
        o.ProfileName = "v" + Guid.NewGuid().ToString("N");
        o.IsInPrivateModeEnabled = true;
        return o;
    }

    private static readonly HashSet<string> Offered = ["cut", "copy", "paste", "pasteAndMatchStyle", "selectAll", "undo", "redo", "copyLinkLocation", "copyImage", "emoji", "spellCheck"];

    /// <summary>What a page of ours needs, and none of what a browser offers besides.</summary>
    public static void Plain(CoreWebView2 web, string beetle)
    {
        var s = web.Settings;
        s.IsWebMessageEnabled = s.IsScriptEnabled = true;
        s.AreHostObjectsAllowed = s.AreDevToolsEnabled = s.IsStatusBarEnabled = s.IsBuiltInErrorPageEnabled = s.IsSwipeNavigationEnabled = false;
        s.IsPasswordAutosaveEnabled = s.IsGeneralAutofillEnabled = s.AreBrowserAcceleratorKeysEnabled = false;
        // It only ever loads this Beetle's own page, and Microsoft would be told the address of each.
        s.IsReputationCheckingRequired = false;
        web.ContextMenuRequested += (_, e) =>
        {
            for (var i = e.MenuItems.Count - 1; i >= 0; i--) if (!Offered.Contains(e.MenuItems[i].Name)) e.MenuItems.RemoveAt(i);
            e.Handled = e.MenuItems.Count == 0;
        };
        web.PermissionRequested += (_, e) =>
        {
            e.SavesInProfile = false;
            // Pressed by them, in Beetle's own page: Paste in a sheet, and speaking into a document, which Windows' web view asks about.
            var theirs = e.IsUserInitiated && OpenLinks.SameOrigin(e.Uri, beetle);
            e.State = e.PermissionKind switch
            {
                CoreWebView2PermissionKind.MultipleAutomaticDownloads => CoreWebView2PermissionState.Allow,
                CoreWebView2PermissionKind.ClipboardRead when theirs => CoreWebView2PermissionState.Allow,
                CoreWebView2PermissionKind.Microphone when theirs => CoreWebView2PermissionState.Default,
                _ => CoreWebView2PermissionState.Deny,
            };
        };
        web.LaunchingExternalUriScheme += (_, e) => e.Cancel = true;
        web.BasicAuthenticationRequested += (_, e) => e.Cancel = true;
    }
}
