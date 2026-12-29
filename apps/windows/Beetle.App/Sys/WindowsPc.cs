using System.Diagnostics;
using System.Text;
using System.Windows.Automation;
using System.Windows.Media.Imaging;
using Beetle.Core.Computer;

namespace Beetle.App.Sys;

/// <summary>What Windows does for a silicon that was allowed it: programs, other apps, the screen and the clipboard.</summary>
public sealed class WindowsPc : IPc
{
    public Task Ready(IReadOnlyList<string>? confine, CancellationToken ct) => confine is not { Count: > 0 } ? Task.CompletedTask : Task.Run(() => { Fence.Open(confine); Fence.CloseLogins(); }, ct);
    public IRunning Start(Launch launch, Action<string> output, Action<int> ended) => Running.Start(launch, output, ended);

    // Only writing is kept from apps there.
    public string? Kept(Job job, string path) => job.Kind is "file.write" or "file.push" ? Wants.Folder(path) : null;

    // ---------- shells ----------

    public string? ShellPath(string name) => Path_(name.Length > 0 ? name : Path_("pwsh") is not null ? "pwsh" : "powershell");

    /// <summary>Only from where Windows and its installers put them: a program of the same name on the path is not it.</summary>
    public static string? Path_(string name)
    {
        var sys = Environment.GetFolderPath(Environment.SpecialFolder.System);
        var files = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        string[] at = name switch
        {
            "pwsh" => [Path.Combine(files, "PowerShell", "7", "pwsh.exe"), Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "WindowsApps", "Microsoft.PowerShell_8wekyb3d8bbwe", "pwsh.exe")],
            "powershell" => [Path.Combine(sys, "WindowsPowerShell", "v1.0", "powershell.exe")], "cmd" => [Path.Combine(sys, "cmd.exe")], "wsl" => Linux ? [Path.Combine(sys, "wsl.exe")] : [], _ => [],
        };
        return at.FirstOrDefault(File.Exists);
    }

    // wsl.exe is there on every Windows; a Linux to run is not.
    private static bool Linux { get { using var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Lxss"); return k?.GetValue("DefaultDistribution") is string; } }

    // ---------- jobs ----------

    public async Task<(J? Result, byte[]? File)> Do(Job job, CancellationToken ct)
    {
        var a = job.Args;
        switch (job.Kind)
        {
            case "clipboard.read": return (await OnScreen(Copied), null);
            case "clipboard.write": if (!await OnScreen(() => Pasteboard.Put(a.S("text")))) throw new PcException("Another app holds the clipboard. Try again."); return (J.Obj(("copied", true)), null);
            case "screenshot": return await Task.Run(() => Picture(a), ct);
            case "open" when a.Said("url") is { } url: Process.Start(new ProcessStartInfo(new Uri(url).AbsoluteUri) { UseShellExecute = true })?.Dispose(); return (J.Obj(("opened", url)), null);
            case "open": return (await OpenApp(a.S("app"), job.Really, ct), null);
            case "app.list": return (await Task.Run(OpenApps, ct), null);
            case "app.focus": return (await Task.Run(() => { var w = Find(a.S("app"), true); Raise(w.Hwnd); return J.Obj(("app", w.App), ("title", w.Title), ("front", Win.GetForegroundWindow() == w.Hwnd)); }, ct), null);
            case "app.quit": return (await Quit(a.S("app"), ct), null);
            case "window.list": return (await Task.Run(() => Windows_(a.Said("app")), ct), null);
            case "ui.tree": return (await Automated(() => Tree(job.Silicon.Id, a.S("app"), ct), ct), null);
            case "ui.act": return (await Automated(() => Act(job.Silicon.Id, a, job.On, ct), ct), null);
            default: throw new PcException("This PC does not know that.");
        }
    }

    private static Task<T> OnScreen<T>(Func<T> what) => Application.Current.Dispatcher.InvokeAsync(what).Task;

    /// <summary>Some apps answer slowly, or never: the job's own time is kept to all the same.</summary>
    private static async Task<J> Automated(Func<J> what, CancellationToken ct)
    {
        try { return await Task.Run(what, ct).WaitAsync(TimeSpan.FromSeconds(60), ct); }
        catch (TimeoutException) { throw new PcException("The app does not answer."); }
        catch (ElementNotAvailableException) { throw new PcException("That is not there any more. Look at the app again with ui.tree."); }
        catch (ElementNotEnabledException) { throw new PcException("That cannot be used now."); }
        catch (NoClickablePointException) { throw new PcException("That is not on the screen now. Scroll to it first."); }
        catch (Exception e) when (e is InvalidOperationException or System.Runtime.InteropServices.COMException or ArgumentException) { throw new PcException($"The app said no: {e.Message}"); }
    }

    private static J Copied()
    {
        // What a password manager copies is marked so that nothing keeps it: by a mark that is there, or by one that says 0.
        static bool No(IDataObject o, string mark) => o.GetDataPresent(mark) && o.GetData(mark) is MemoryStream m && m.ReadByte() == 0;
        if (Clipboard.GetDataObject() is { } o && (o.GetDataPresent("ExcludeClipboardContentFromMonitorProcessing") || o.GetDataPresent("Clipboard Viewer Ignore") || No(o, "CanIncludeInClipboardHistory") || No(o, "CanUploadToCloudClipboard"))) throw new PcException("What is copied now is marked as private.");
        if (Clipboard.ContainsText()) return J.Obj(("text", Words.Clip(Clipboard.GetText(), 1_000_000)));
        if (Clipboard.ContainsFileDropList()) return J.Obj(("files", J.Texts(Clipboard.GetFileDropList().Cast<string>())));
        return Clipboard.ContainsImage() ? J.Obj(("kind", "image")) : J.Obj(("text", ""));
    }

    // ---------- apps and windows ----------

    internal sealed record Seen(IntPtr Hwnd, int Pid, string Process, string App, string Title);

    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> Named = new(StringComparer.OrdinalIgnoreCase);
    private static (string Process, string App) NameOf(int pid)
    {
        try
        {
            using var p = Process.GetProcessById(pid);
            string? file = null;
            try { file = p.MainModule?.FileName; } catch (Exception e) when (e is System.ComponentModel.Win32Exception or InvalidOperationException) { }
            var name = file is null ? p.ProcessName : Named.GetOrAdd(file, f => { try { return FileVersionInfo.GetVersionInfo(f).FileDescription is { Length: > 0 } d ? d : Path.GetFileNameWithoutExtension(f); } catch (FileNotFoundException) { return Path.GetFileNameWithoutExtension(f); } });
            return (p.ProcessName, name);
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException) { return ("", ""); }
    }

    /// <summary>The windows a person would say are open, front first. Beetle's own are never among them.</summary>
    internal static List<Seen> All()
    {
        var all = new List<Seen>();
        Win.EnumWindows((h, _) =>
        {
            if (!Win.IsWindowVisible(h) || (Win.GetWindowLongW(h, -20) & 0x80) != 0) return true;
            if (Win.DwmGetWindowAttribute(h, 14, out int hidden, 4) == 0 && hidden != 0) return true;
            var t = new StringBuilder(512);
            if (Win.GetWindowTextW(h, t, t.Capacity) == 0) return true;
            Win.GetWindowThreadProcessId(h, out var pid);
            if (pid == Environment.ProcessId) return true;
            var (process, app) = NameOf(pid);
            // Store apps are drawn by a frame that is not theirs.
            if (process.Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) app = t.ToString();
            if (process.Length > 0 && !(process.Equals("explorer", StringComparison.OrdinalIgnoreCase) && t.ToString() == "Program Manager")) all.Add(new(h, pid, process, app, t.ToString()));
            return true;
        }, 0);
        return all;
    }

    private static J OpenApps()
    {
        var front = Win.GetForegroundWindow();
        return J.Obj(("apps", J.Arr(All().GroupBy(w => (w.Pid, w.App)).Select(g => J.Obj(("name", g.Key.App), ("id", g.First().Process), ("pid", g.Key.Pid), ("front", g.Any(w => w.Hwnd == front)), ("windows", g.Count()))))));
    }

    private static J Windows_(string? app)
    {
        var front = Win.GetForegroundWindow();
        return J.Obj(("windows", J.Arr(All().Where(w => app is null || Same(w, app)).Select(w =>
        {
            Win.GetWindowRect(w.Hwnd, out var r);
            return J.Obj(("app", w.App), ("title", w.Title), ("front", w.Hwnd == front), ("minimized", Win.IsIconic(w.Hwnd)), ("x", r.L), ("y", r.T), ("w", r.W), ("h", r.H));
        }))));
    }

    private static string Bare(string s) => s.Trim().EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? s.Trim()[..^4] : s.Trim();
    private static bool Same(Seen w, string app) { app = Bare(app); return w.App.Equals(app, StringComparison.OrdinalIgnoreCase) || w.Process.Equals(app, StringComparison.OrdinalIgnoreCase); }

    /// <summary>The window meant by a name. What it really is, not what it was called, decides whether it may be touched.</summary>
    internal static Seen Find(string app, bool act)
    {
        var all = All();
        var bare = Bare(app);
        var w = all.FirstOrDefault(x => Same(x, app)) ?? all.FirstOrDefault(x => x.App.StartsWith(bare, StringComparison.OrdinalIgnoreCase)) ?? all.FirstOrDefault(x => bare.Length > 2 && (x.App.Contains(bare, StringComparison.OrdinalIgnoreCase) || x.Title.Contains(bare, StringComparison.OrdinalIgnoreCase)));
        if (w is null)
        {
            if (Process.GetCurrentProcess().ProcessName.Equals(bare, StringComparison.OrdinalIgnoreCase)) throw new PcException("Beetle itself is out of reach.");
            throw new PcException($"{app} is not open. Open now: {Words.Listed(all.Select(x => x.App).Distinct().Take(20).ToList())}.");
        }
        if ((Gate.OutOfReach(w.Process, act) ?? Gate.OutOfReach(w.App, act)) is { } why) throw new PcException(why);
        // Whatever program is in it, a terminal takes what is typed as a terminal does.
        if (act && IsTerminal(w.Hwnd)) throw new PcException($"{w.App} is open in a terminal. That takes the terminal part.");
        return w;
    }

    private static bool IsTerminal(IntPtr h) { var c = new StringBuilder(64); Win.GetClassNameW(h, c, c.Capacity); return c.ToString() is "ConsoleWindowClass" or "CASCADIA_HOSTING_WINDOW_CLASS" or "PseudoConsoleWindow"; }

    internal static void Raise(IntPtr h)
    {
        if (Win.IsIconic(h)) Win.ShowWindow(h, 9);
        if (Win.SetForegroundWindow(h) && Win.GetForegroundWindow() == h) return;
        // Windows lets a program bring another to the front only beside the one that is.
        var front = Win.GetWindowThreadProcessId(Win.GetForegroundWindow(), out _);
        var me = Win.GetCurrentThreadId();
        Win.AttachThreadInput(me, front, true);
        Win.SetForegroundWindow(h);
        Win.AttachThreadInput(me, front, false);
        Thread.Sleep(120);
    }

    private static async Task<J> Quit(string app, CancellationToken ct)
    {
        var w = await Task.Run(() => Find(app, true), ct);
        // As if they closed its windows: an app with something unsaved asks, and is never forced.
        foreach (var x in All().Where(x => x.Pid == w.Pid && x.App == w.App)) Win.PostMessageW(x.Hwnd, 0x10, 0, 0);
        for (var i = 0; i < 25; i++)
        {
            await Task.Delay(200, ct);
            if (!All().Any(x => x.Pid == w.Pid && x.App == w.App)) return J.Obj(("app", w.App), ("quit", true));
        }
        return J.Obj(("app", w.App), ("quit", false), ("note", "It is still open. It may be asking about something unsaved."));
    }

    // ---------- installed apps ----------

    /// <summary>
    /// What the Start menu lists: a name, and how the shell knows it. The apps of the Store's kind first, then the shortcuts everybody
    /// here has, then this account's own. With <paramref name="one"/>, also where that one leads.
    /// </summary>
    private static (List<(string Name, string Id)> All, string? Target, string Arguments) InStart(Func<List<(string Name, string Id)>, int>? one)
    {
        var o = new List<(string, string)>();
        string? target = null, arguments = null;
        var t = new Thread(() =>
        {
            try
            {
                dynamic shell = Activator.CreateInstance(System.Type.GetTypeFromProgID("Shell.Application")!)!;
                var items = new List<dynamic>();
                foreach (var i in shell.NameSpace("shell:AppsFolder").Items()) if ((string)i.Path is var id && id.Contains('!')) { o.Add(((string)i.Name, id)); items.Add(i); }
                void Look(dynamic? folder, int deep)
                {
                    if (folder is null || deep > 6) return;
                    foreach (var i in folder.Items())
                    {
                        if (((string)i.Path).EndsWith(".lnk", StringComparison.OrdinalIgnoreCase)) { o.Add(((string)i.Name, (string)i.Path)); items.Add(i); }
                        else if ((bool)i.IsFolder) Look(i.GetFolder, deep + 1);
                    }
                }
                foreach (var at in new[] { Environment.SpecialFolder.CommonStartMenu, Environment.SpecialFolder.StartMenu })
                    if (Environment.GetFolderPath(at) is { Length: > 0 } dir) Look(shell.NameSpace(dir), 0);
                if (one is null || one(o) is var n && (n < 0 || !o[n].Item2.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase))) return;
                var link = items[n].GetLink;
                (target, arguments) = ((string?)link.Path, (string?)link.Arguments);
            }
            catch (Exception e) when (e is System.Runtime.InteropServices.COMException or Microsoft.CSharp.RuntimeBinder.RuntimeBinderException or ArgumentException or UnauthorizedAccessException) { }
        });
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        return t.Join(15_000) ? (o, target, arguments?.Trim() ?? "") : ([], null, "");
    }

    internal static List<(string Name, string Id)> Installed() => InStart(null).All;

    /// <summary>An app of the Start menu, and what it would really start. A shortcut there may be anybody's, also one that a silicon made.</summary>
    internal sealed record Found(string Name, string Id, string? Target, string Arguments)
    {
        /// <summary>From a store or an installer of the whole PC, which only an administrator lets in: nothing a silicon could have put there, and nothing passed to it.</summary>
        public bool Trusted { get; init; }
        public string Words => Arguments.Length > 0 ? $"{Target} {Arguments}" : Target ?? "";
    }

    private static Found Lookup(string app)
    {
        var bare = Bare(app);
        var at = -1;
        var (all, target, arguments) = InStart(l =>
        {
            at = l.FindIndex(a => a.Name.Equals(bare, StringComparison.OrdinalIgnoreCase));
            if (at < 0) at = l.FindIndex(a => Path.GetFileNameWithoutExtension(a.Id).Equals(bare, StringComparison.OrdinalIgnoreCase));
            if (at < 0) at = l.FindIndex(a => a.Name.StartsWith(bare, StringComparison.OrdinalIgnoreCase));
            return at;
        });
        if (at < 0 || at >= all.Count) throw new PcException($"No app called {app} is installed here.");
        return Judge(all[at].Name, all[at].Id, target, arguments);
    }

    internal static Found Judge(string name, string id, string? target, string arguments)
    {
        if ((Gate.OutOfReach(name, true) ?? Gate.OutOfReach(id.Split('!')[0], true)) is { } why) throw new PcException(why);
        if (Packaged(id)) return new Found(name, id, null, "") { Trusted = true };
        if (string.IsNullOrEmpty(target) || !target.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || new Folders("", []).Real(target) is not { } real) throw new PcException($"{name} is not a program that can be opened this way.");
        if (Gate.OutOfReach(real, true) is { } no) throw new PcException(no);
        string Of(Environment.SpecialFolder f) => Environment.GetFolderPath(f).TrimEnd('\\');
        var windows = Of(Environment.SpecialFolder.Windows);
        // Parts of Windows' own folder are open to everybody, so only what lies right in these.
        var trusted = arguments.Length == 0 && (new[] { Of(Environment.SpecialFolder.ProgramFiles), Of(Environment.SpecialFolder.ProgramFilesX86) }.Any(f => f.Length > 0 && real.StartsWith(f + "\\", StringComparison.OrdinalIgnoreCase))
            || Path.GetDirectoryName(real) is { } d && (d.Equals(windows, StringComparison.OrdinalIgnoreCase) || d.Equals(Of(Environment.SpecialFolder.System), StringComparison.OrdinalIgnoreCase)));
        return new Found(name, id, real, arguments) { Trusted = trusted };
    }

    /// <summary>An app of the Store's kind, signed: Windows starts it by its name, and no shortcut comes in between.</summary>
    private static bool Packaged(string id)
    {
        if (id.IndexOf('!') is var at && at <= 0) return false;
        try { return new global::Windows.Management.Deployment.PackageManager().FindPackagesForUser("", id[..at]).Any(p => p.SignatureKind is not (global::Windows.ApplicationModel.PackageSignatureKind.None or global::Windows.ApplicationModel.PackageSignatureKind.Developer)); }
        catch (Exception e) when (e is System.Runtime.InteropServices.COMException or ArgumentException or UnauthorizedAccessException or InvalidOperationException) { return false; }
    }

    [System.Runtime.InteropServices.ComImport, System.Runtime.InteropServices.Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), System.Runtime.InteropServices.InterfaceType(System.Runtime.InteropServices.ComInterfaceType.InterfaceIsIUnknown)]
    private interface IActivates { [System.Runtime.InteropServices.PreserveSig] int Activate([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string id, [System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string? arguments, int how, out uint process); }

    public Task<string?> Leads(Job job, CancellationToken ct) => Task.Run(() => Lookup(job.Args.S("app")) is { Trusted: false } f ? f.Words : null, ct);

    /// <param name="seen">What the person was shown that it starts, when they had to be.</param>
    private static async Task<J> OpenApp(string app, string? seen, CancellationToken ct)
    {
        var h = await Task.Run(() => Lookup(app), ct);
        if (!h.Trusted && h.Words != seen) throw new PcException($"{h.Name} leads somewhere else now.");
        if (h.Target is { } exe) Process.Start(new ProcessStartInfo(exe, h.Arguments) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe)! })?.Dispose();
        else
        {
            var way = (IActivates)Activator.CreateInstance(System.Type.GetTypeFromCLSID(new Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C"))!)!;
            var said = await Task.Run(() => way.Activate(h.Id, null, 0, out _), ct);
            if (said < 0) throw new PcException($"Windows did not open {h.Name} (0x{said:X8}).");
        }
        for (var i = 0; i < 25; i++) { await Task.Delay(200, ct); if (All().Any(w => Same(w, h.Name) || w.Title.Contains(h.Name, StringComparison.OrdinalIgnoreCase))) return J.Obj(("app", h.Name), ("open", true)); }
        return J.Obj(("app", h.Name), ("open", false), ("note", "It was started, and shows no window yet."));
    }

    // ---------- the screen ----------

    internal static (J?, byte[]?) Picture(J a)
    {
        Win.RECT r;
        BitmapSource? shot;
        if (a.Said("app") is { } app)
        {
            var w = Find(app, false);
            if (Win.IsIconic(w.Hwnd)) throw new PcException($"{w.App} is minimized, so there is nothing to see. Bring it to the front first.");
            Win.GetWindowRect(w.Hwnd, out r);
            // The window itself, also when another lies over it.
            shot = Shot(r.W, r.H, (dc, _) => Win.PrintWindow(w.Hwnd, dc, 2));
            if (Win.DwmGetWindowAttribute(w.Hwnd, 9, out Win.RECT see, 16) == 0 && shot is not null && see.W > 0 && see.W < r.W) shot = new CroppedBitmap(shot, new Int32Rect(Math.Max(0, see.L - r.L), Math.Max(0, see.T - r.T), Math.Min(see.W, r.W), Math.Min(see.H, r.H)));
        }
        else
        {
            var all = new List<Win.RECT>();
            Win.EnumDisplayMonitors(0, 0, (IntPtr _, IntPtr _, ref Win.RECT m, IntPtr _) => { all.Add(m); return true; }, 0);
            all = [.. all.OrderBy(m => m.L != 0 || m.T != 0)];
            var n = a.Io("display") ?? 0;
            if (all.Count == 0) throw new PcException("This PC has no screen now.");
            if (n >= all.Count) throw new PcException($"This PC has {Words.Count(all.Count, "screen")}; the first is 0.");
            r = all[n];
            shot = Shot(r.W, r.H, (dc, screen) => Win.BitBlt(dc, 0, 0, r.W, r.H, screen, r.L, r.T, 0x00CC0020 | 0x40000000));
        }
        if (shot is null) throw new PcException("Windows gave no picture. The screen may be locked.");
        var png = new PngBitmapEncoder();
        png.Frames.Add(BitmapFrame.Create(shot));
        using var o = new MemoryStream();
        png.Save(o);
        return (J.Obj(("width", shot.PixelWidth), ("height", shot.PixelHeight), ("type", "image/png")), o.ToArray());
    }

    private static BitmapSource? Shot(int w, int h, Func<IntPtr, IntPtr, bool> draw)
    {
        if (w <= 0 || h <= 0) return null;
        var screen = Win.GetDC(0);
        var dc = Win.CreateCompatibleDC(screen);
        var bmp = Win.CreateCompatibleBitmap(screen, w, h);
        var was = Win.SelectObject(dc, bmp);
        try
        {
            if (!draw(dc, screen)) return null;
            Win.SelectObject(dc, was);
            var s = System.Windows.Interop.Imaging.CreateBitmapSourceFromHBitmap(bmp, 0, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions());
            var o = new FormatConvertedBitmap(s, PixelFormats.Bgr24, null, 0);
            o.Freeze();
            return o;
        }
        finally { Win.DeleteObject(bmp); Win.DeleteDC(dc); Win.ReleaseDC(0, screen); }
    }

    // ---------- other apps, by what they show ----------

    // What each silicon was shown last, by its number there.
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, (string App, List<AutomationElement> All, List<string> Names)> _shown = new();
    private const int Most = 1500;

    /// <summary>What it is called. An older box for a password without a label is "called" what is typed in it.</summary>
    private static string NameOf(AutomationElement.AutomationElementInformation e) => e.IsPassword && e.FrameworkId is not ("Chrome" or "WPF" or "XAML" or "DirectUI" or "Gecko") ? "" : e.Name ?? "";

    private J Tree(string silicon, string app, CancellationToken ct)
    {
        var w = Find(app, false);
        var root = AutomationElement.FromHandle(w.Hwnd);
        var refs = new List<AutomationElement>();
        var names = new List<string>();
        var o = new List<J>();
        var cache = new CacheRequest { TreeScope = TreeScope.Element | TreeScope.Children, AutomationElementMode = AutomationElementMode.Full };
        foreach (var p in new[] { AutomationElement.NameProperty, AutomationElement.ControlTypeProperty, AutomationElement.IsEnabledProperty, AutomationElement.HasKeyboardFocusProperty, AutomationElement.IsPasswordProperty, AutomationElement.IsOffscreenProperty, AutomationElement.ProcessIdProperty, AutomationElement.AutomationIdProperty, AutomationElement.FrameworkIdProperty, ValuePattern.ValueProperty, TogglePattern.ToggleStateProperty, SelectionItemPattern.IsSelectedProperty }) cache.Add(p);
        void Walk(AutomationElement e, int depth)
        {
            if (o.Count >= Most || depth > 40) return;
            ct.ThrowIfCancellationRequested();
            var c = e.GetUpdatedCache(cache);
            // A window of Beetle's can sit in another's tree, as a dialog's owner does.
            if (c.Cached.ProcessId == Environment.ProcessId) return;
            var role = c.Cached.ControlType?.ProgrammaticName.Split('.')[^1] ?? "Custom";
            var name = NameOf(c.Cached);
            var secret = c.Cached.IsPassword;
            // Windows' own rich boxes end what they say with the mark of the last paragraph, which nobody typed.
            var value = secret ? "(hidden)" : (c.GetCachedPropertyValue(ValuePattern.ValueProperty) as string)?.TrimEnd('\r');
            object toggled = c.GetCachedPropertyValue(TogglePattern.ToggleStateProperty, true), chosen = c.GetCachedPropertyValue(SelectionItemPattern.IsSelectedProperty, true);
            // Boxes that only hold others say nothing, and go.
            var says = name.Length > 0 || value is { Length: > 0 } || role is not ("Pane" or "Group" or "Custom" or "Separator" or "Thumb");
            if (says && !c.Cached.IsOffscreen || depth == 0)
            {
                refs.Add(e);
                names.Add($"{role.ToLowerInvariant()} “{Words.Clip(name, 200)}”");
                o.Add(J.Obj(("ref", refs.Count), ("role", role.ToLowerInvariant()), ("name", Words.Clip(name, 400)), ("value", value is { Length: > 0 } ? Words.Clip(value, 2000) : toggled is ToggleState t ? t.ToString().ToLowerInvariant() : null), ("selected", chosen is true ? true : null), ("enabled", c.Cached.IsEnabled ? null : false), ("focused", c.Cached.HasKeyboardFocus ? true : null), ("depth", depth)));
            }
            foreach (AutomationElement k in c.CachedChildren) Walk(k, says ? depth + 1 : depth);
        }
        Walk(root, 0);
        _shown[silicon] = (w.Process, refs, names);
        return J.Obj(("app", w.App), ("title", w.Title), ("elements", J.Arr(o)), ("more", o.Count >= Most ? true : null));
    }

    public string? Meant(Job job) => job.Kind == "ui.act" && int.TryParse(job.Args.S("target"), out var n) && _shown.TryGetValue(job.Silicon.Id, out var s) && n >= 1 && n <= s.Names.Count ? s.Names[n - 1] : null;

    private AutomationElement Target(string silicon, Seen w, string target, string? on)
    {
        if (int.TryParse(target, out var n))
        {
            if (!_shown.TryGetValue(silicon, out var s) || s.App != w.Process) throw new PcException($"Look at {w.App} with ui.tree first.");
            // Another look came between, and the number is another thing's now.
            if (on is not null && (n < 1 || n > s.Names.Count || !ReferenceEquals(s.Names[n - 1], on))) throw new PcException("What it was shown has changed. Ask once more.");
            return n >= 1 && n <= s.All.Count ? s.All[n - 1] : throw new PcException($"There is no {n} in what ui.tree showed.");
        }
        var root = AutomationElement.FromHandle(w.Hwnd);
        return root.FindFirst(TreeScope.Descendants, new OrCondition(new PropertyCondition(AutomationElement.NameProperty, target, PropertyConditionFlags.IgnoreCase), new PropertyCondition(AutomationElement.AutomationIdProperty, target))) ?? throw new PcException($"{w.App} shows nothing called “{Words.Clip(target, 60)}”.");
    }

    private J Act(string silicon, J a, string? on, CancellationToken ct)
    {
        var w = Find(a.S("app"), true);
        var action = a.Said("action") ?? "press";
        var e = action == "raise" && a.S("target").Length == 0 ? AutomationElement.FromHandle(w.Hwnd) : Target(silicon, w, a.S("target"), on);
        var now = e.Current;
        // Asked again of the thing itself: whose it is, not whose window it was in.
        var (process, name) = NameOf(now.ProcessId);
        if (now.ProcessId == Environment.ProcessId) throw new PcException("Beetle itself is out of reach.");
        if ((Gate.OutOfReach(process, true) ?? Gate.OutOfReach(name, true)) is { } why) throw new PcException(why);
        if (now.IsPassword && action is ("type" or "set")) throw new PcException("That is for a password. Only the person types those.");
        var text = a.S("text");
        T? Way<T>(AutomationPattern p) where T : BasePattern => e.TryGetCurrentPattern(p, out var x) ? (T)x : null;
        ct.ThrowIfCancellationRequested();
        switch (action)
        {
            case "press":
                if (Way<InvokePattern>(InvokePattern.Pattern) is { } i) i.Invoke();
                else if (Way<TogglePattern>(TogglePattern.Pattern) is { } t) t.Toggle();
                else if (Way<SelectionItemPattern>(SelectionItemPattern.Pattern) is { } s) s.Select();
                else if (Way<ExpandCollapsePattern>(ExpandCollapsePattern.Pattern) is { } x) { if (x.Current.ExpandCollapseState == ExpandCollapseState.Collapsed) x.Expand(); else x.Collapse(); }
                else Click(w, e, false);
                break;
            case "menu": Click(w, e, true); break;
            case "focus": Raise(w.Hwnd); e.SetFocus(); break;
            case "raise": Raise(w.Hwnd); break;
            case "select": (Way<SelectionItemPattern>(SelectionItemPattern.Pattern) ?? throw new PcException("That cannot be selected.")).Select(); break;
            case "set":
                if (Way<ValuePattern>(ValuePattern.Pattern) is { } v && !v.Current.IsReadOnly) v.SetValue(text);
                else if (Way<RangeValuePattern>(RangeValuePattern.Pattern) is { } r && double.TryParse(text, System.Globalization.CultureInfo.InvariantCulture, out var d)) r.SetValue(Math.Clamp(d, r.Current.Minimum, r.Current.Maximum));
                else throw new PcException("That has no value to set. Use type.");
                break;
            case "type":
                Raise(w.Hwnd);
                e.SetFocus();
                Thread.Sleep(80);
                Type(w, text, ct);
                break;
            case "scroll":
                if (Way<ScrollPattern>(ScrollPattern.Pattern) is { } c) c.Scroll(text switch { "left" => ScrollAmount.LargeDecrement, "right" => ScrollAmount.LargeIncrement, _ => ScrollAmount.NoAmount }, text switch { "up" => ScrollAmount.LargeDecrement, "left" or "right" => ScrollAmount.NoAmount, _ => ScrollAmount.LargeIncrement });
                else if (Way<ScrollItemPattern>(ScrollItemPattern.Pattern) is { } si) si.ScrollIntoView();
                else throw new PcException("That does not scroll.");
                break;
            default: throw new PcException($"“{action}” is not something to do there.");
        }
        return J.Obj(("app", w.App), ("did", action), ("on", NameOf(now) is { Length: > 0 } nn ? Words.Clip(nn, 200) : a.S("target")));
    }

    /// <summary>The keyboard and the mouse go to whatever is in front: only while that is still the app that was meant.</summary>
    private static void StillThere(Seen w)
    {
        Win.GetWindowThreadProcessId(Win.GetForegroundWindow(), out var p);
        if (p != w.Pid) throw new PcException($"{w.App} is not in front any more, so nothing was typed or pressed there.");
    }

    private static void Click(Seen w, AutomationElement e, bool right)
    {
        Raise(w.Hwnd);
        var at = e.GetClickablePoint();
        Win.GetWindowThreadProcessId(Win.WindowFromPoint(new() { X = (int)at.X, Y = (int)at.Y }), out var p);
        if (p != e.Current.ProcessId && p != w.Pid) throw new PcException("Something else lies over it.");
        StillThere(w);
        Press(at, right);
    }

    /// <summary>The mouse goes there and presses what lies there, as a hand would.</summary>
    internal static void Press(System.Windows.Point at, bool right = false)
    {
        var (vx, vy, vw, vh) = Screens();
        uint down = right ? 0x8u : 0x2u, up = right ? 0x10u : 0x4u;
        const uint move = 0x1 | 0x8000 | 0x4000;
        Win.INPUT M(uint f) => new() { Type = 0, U = new() { Mouse = new() { X = (int)((at.X - vx + 0.5) * 65536 / vw), Y = (int)((at.Y - vy + 0.5) * 65536 / vh), Flags = f } } };
        Win.INPUT[] all = [M(move), M(move | down), M(move | up)];
        if (Win.SendInput(3, all, System.Runtime.InteropServices.Marshal.SizeOf<Win.INPUT>()) != 3) throw new PcException("Windows did not let Beetle press there. The app may run as administrator.");
    }

    private static (int X, int Y, int W, int H) Screens()
    {
        int l = 0, t = 0, r = 1, b = 1;
        Win.EnumDisplayMonitors(0, 0, (IntPtr _, IntPtr _, ref Win.RECT m, IntPtr _) => { (l, t, r, b) = (Math.Min(l, m.L), Math.Min(t, m.T), Math.Max(r, m.R), Math.Max(b, m.B)); return true; }, 0);
        return (l, t, r - l, b - t);
    }

    private static void Type(Seen w, string text, CancellationToken ct)
    {
        foreach (var piece in text.ReplaceLineEndings("\r").Chunk(40))
        {
            ct.ThrowIfCancellationRequested();
            StillThere(w);
            // Where the letters go may have moved to a password field by itself.
            if (AutomationElement.FocusedElement is { } f && f.Current.IsPassword) throw new PcException("That is for a password. Only the person types those.");
            Strike(piece);
            Thread.Sleep(15);
        }
    }

    /// <summary>These letters on the keyboard; Return and Tab as their own keys.</summary>
    internal static void Strike(IEnumerable<char> letters)
    {
        var all = letters.SelectMany(c => c is '\r' or '\t' ? new[] { K((ushort)(c == '\r' ? 0x0D : 0x09), 0, 0), K((ushort)(c == '\r' ? 0x0D : 0x09), 0, 2) } : [K(0, c, 4), K(0, c, 4 | 2)]).ToArray();
        if (Win.SendInput((uint)all.Length, all, System.Runtime.InteropServices.Marshal.SizeOf<Win.INPUT>()) != all.Length) throw new PcException("Windows did not let Beetle type there. The app may run as administrator.");
    }

    /// <summary>One key by its number.</summary>
    internal static void Key(ushort key) { Win.INPUT[] all = [K(key, 0, 0), K(key, 0, 2)]; _ = Win.SendInput(2, all, System.Runtime.InteropServices.Marshal.SizeOf<Win.INPUT>()); }

    private static Win.INPUT K(ushort key, ushort scan, uint flags) => new() { Type = 1, U = new() { Key = new() { Key = key, Scan = scan, Flags = flags } } };
}
