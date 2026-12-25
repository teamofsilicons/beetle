using Beetle.App.Sys;
using Beetle.Core.Computer;

namespace Beetle.App.Views;

/// <summary>What is always seen while a silicon does something on this PC: who, what exactly, and a way to end it.</summary>
public static class RunSign
{
    private static Window? _window;
    private static string _is = "";

    private static string About(Core.Computer.Item i) => i.IsTerminal ? $"has a terminal open{(i.Program is { } p ? $", running {p}" : "")}" : Words.Clip(i.Job.What, 400).ReplaceLineEndings(" ");

    private static FrameworkElement Body(IReadOnlyList<Core.Computer.Item> run, bool floats)
    {
        var first = run[^1];
        var words = new TextBlock { FontFamily = Skin.Font, FontSize = 13.5, Foreground = Skin.Ink, TextTrimming = TextTrimming.CharacterEllipsis, VerticalAlignment = VerticalAlignment.Center, ToolTip = Words.Clip(first.Job.What, 2000) };
        words.Inlines.Add(new System.Windows.Documents.Run(first.Silicon.Label + " ") { FontWeight = FontWeights.SemiBold });
        if (first.IsTerminal) words.Inlines.Add(new System.Windows.Documents.Run(About(first)));
        else { words.Inlines.Add(new System.Windows.Documents.Run("on this PC: ")); words.Inlines.Add(new System.Windows.Documents.Run(About(first)) { FontFamily = Skin.Mono, FontSize = 12.5 }); }
        if (run.Count > 1) words.Inlines.Add(new System.Windows.Documents.Run($"  and {run.Count - 1} more") { Foreground = Skin.Soft });
        var more = floats ? null : Btn("Show", Kind.Quiet, null, () => Here.Shell.Go("pc/activity"));
        return Row(10, new Avatar(first.Silicon, 24), words.Grow(), more, Btn("Stop everything", Kind.Danger, "stop", () => Here.Pc.Runner.StopAll()).Tip("Stop everything (Ctrl+Shift+.)").Id("stop-everything"));
    }

    public static FrameworkElement Strip(IReadOnlyList<Core.Computer.Item> run) => new Border { Background = Skin.WarnSoft, BorderBrush = Skin.B(0xF1E3C4), BorderThickness = new(0, 0, 0, 1), Padding = new(16, 6, 8, 6), Child = Body(run, false) };

    /// <summary>While Beetle's window is not the one in front, the sign floats at the top of the screen.</summary>
    public static void Show(IReadOnlyList<Core.Computer.Item> run)
    {
        var floats = run.Count > 0 && !(Here.Shell is { IsActive: true, WindowState: not WindowState.Minimized });
        if (!floats) { _window?.Close(); _window = null; _is = ""; return; }
        if (_window is null)
        {
            _window = new Window { Title = "Beetle: a silicon is using this PC", WindowStyle = WindowStyle.None, AllowsTransparency = true, Background = Brushes.Transparent, ShowInTaskbar = false, ShowActivated = false, Topmost = true, ResizeMode = ResizeMode.NoResize, SizeToContent = SizeToContent.WidthAndHeight, MaxWidth = 620, UseLayoutRounding = true };
            _window.SourceInitialized += (s, _) => Native.Quiet((Window)s!);
            _window.SizeChanged += (s, _) => { var w = (Window)s!; var a = SystemParameters.WorkArea; (w.Left, w.Top) = (a.Left + (a.Width - w.ActualWidth) / 2, a.Top + 10); };
        }
        var sign = string.Join('|', run.Select(i => i.Id + i.Program));
        if (sign != _is) { _is = sign; _window.Content = Round(Body(run, true).With(b => b.MaxWidth = 590), Skin.White, 14, new(11, 7, 7, 7), Skin.LineStrong).Pad(4); }
        if (!_window.IsVisible) _window.Show();
    }
}

/// <summary>They are on a call on another device: it can go on here.</summary>
public static class CallStrip
{
    public static FrameworkElement Make(OnCall c) => new Border { Background = Skin.GoodSoft, BorderBrush = Skin.Line, BorderThickness = new(0, 0, 0, 1), Padding = new(16, 6, 8, 6), Child = Row(10, new Avatar(c.With, 24), Text($"On a call with {(c.Group && c.Others.Count > 0 ? Calls.NamesOf([c.With.FirstName, .. c.Others.Select(o => o.FirstName)]) : c.With.Label)}{(c.Device is { } d && !c.Here ? $" · {d}" : "")}", 14, null, null, false).Grow(), Btn(c.Here ? "Go on" : "Move here", Kind.Accent, "phone-incoming", () => Here.Calls.MoveHere(c)).Id("move-call-here")) };
}

/// <summary>The one offer of a newer Beetle. Nothing is fetched before a press.</summary>
public static class UpdateStrip
{
    public static FrameworkElement Make()
    {
        var u = Here.Updates;
        var r = u.Ready!;
        FrameworkElement end = u.Part is { } part ? Row(10, new Meter_(part).Wide(160).At(v: VerticalAlignment.Center), Small($"{part * 100:0}%"))
            : Row(6, Btn("Later", Kind.Quiet, null, u.Later), Btn("Update", Kind.Accent).Does(Now).Id("update"));
        return new Border { Background = Skin.AccentSoft, BorderBrush = Skin.B(0xDCE4FC), BorderThickness = new(0, 0, 0, 1), Padding = new(16, 6, 8, 6), Child = Row(10, Icon("arrow-circle-up", 19, Skin.AccentStrong), Text(u.Problem ?? $"Beetle {r.Name} is here.", 14, u.Problem is null ? Skin.Ink : Skin.Bad).Grow(), end) };
    }

    private static async Task Now()
    {
        var r = Here.Updates.Ready!;
        // Without a checksum from Beetle nothing is run from here: the browser fetches it, and the person decides.
        if (r.Sha256 is null) { Web.Open(r.Url); return; }
        if (await Talk.OpenWindow.Keeps() || await Here.Updates.Fetch() is not { } file) return;
        if (Here.Pc.Runner.Running.Count > 0 && !await Here.Shell.Confirm("Update now?", "A silicon still works on this PC. Updating ends that.", "Update")) return;
        if (Here.Calls.Busy && !await Here.Shell.Confirm("Update now?", "You are on a call. Updating ends it.", "Update")) return;
        if (file.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(file, "/SILENT /NOCANCEL /update=1") { UseShellExecute = true }); Application.Current.Shutdown(); }
        else Talk.ChatFiles.Reveal(file);
    }
}
