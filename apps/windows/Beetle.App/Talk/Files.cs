using System.Diagnostics;
using Beetle.App.Sys;
using Microsoft.Win32;

namespace Beetle.App.Talk;

/// <summary>Files that came in a chat: kept on this PC once fetched, opened by the app that opens such files, saved where the person says.</summary>
public static class ChatFiles
{
    // Windows would run these. They are saved, never opened from a chat.
    private static readonly HashSet<string> Runs = new(StringComparer.OrdinalIgnoreCase)
    {
        ".exe", ".msi", ".msix", ".appx", ".msixbundle", ".appxbundle", ".appinstaller", ".bat", ".cmd", ".com", ".scr", ".pif", ".ps1", ".psm1", ".psd1", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh", ".hta", ".cpl", ".msc", ".jar", ".lnk", ".url", ".reg",
        ".inf", ".scf", ".chm", ".application", ".gadget", ".sys", ".dll", ".ocx", ".vb", ".ws", ".msp", ".mst", ".settingcontent-ms", ".library-ms", ".search-ms", ".iso", ".img", ".vhd", ".vhdx", ".xll", ".diagcab", ".py", ".pyw", ".rdp",
    };
    // Of those, the ones that are only words: Beetle's viewer shows them, and runs nothing.
    private static bool Reads(string name) => Path.GetExtension(name).ToLowerInvariant() is ".js" or ".py" or ".ps1";
    public static bool IsProgram(string name) => Runs.Contains(Path.GetExtension(name.TrimEnd('.', ' ')));

    public static string Address(Attachment a) => a.Url.OrNull() ?? a.Link ?? "";

    public static string SafeName(string? name, string? mime)
    {
        var n = string.Concat((name.OrNull() ?? "file").Where(c => c >= ' ' && !Path.GetInvalidFileNameChars().Contains(c) && c is not ('\u202e' or '\u202d' or '\u2066' or '\u2067' or '\u2068'))).Trim(' ', '.');
        if (n.Length > 120) n = Path.GetFileNameWithoutExtension(n)[..Math.Min(100, Path.GetFileNameWithoutExtension(n).Length)] + Path.GetExtension(n);
        return n.Length == 0 ? "file" : n;
    }

    /// <summary>The file on this PC, fetched if it is not here yet.</summary>
    public static async Task<string> Fetch(Attachment a, Action<double>? part = null, CancellationToken ct = default)
    {
        if (a.Local is { } l && File.Exists(l)) return l;
        var hub = Here.Hub;
        var at = Path.Combine(hub.Places.Files, Places.Hash($"{hub.Session.Current?.AccountId}|{Address(a)}")[..16]);
        Directory.CreateDirectory(at);
        var file = Path.Combine(at, SafeName(a.Name, a.Mime));
        if (File.Exists(file)) return file;
        var temp = file + ".part";
        try
        {
            await using (var f = File.Create(temp)) await hub.Api.Download(Address(a), f, ct, (got, all) => { if ((all ?? a.Size) is > 0 and var n) part?.Invoke((double)got / n); });
            FromTheWeb(temp);
            File.Move(temp, file, true);
        }
        catch (Exception e) { if (e is ApiError a_) FileShut.Heard(Address(a), a_); try { File.Delete(temp); } catch (IOException) { } throw; }
        FileShut.Heard(Address(a), null);
        return file;
    }

    /// <summary>Marked as Windows marks a download, so that it and Office treat it with care.</summary>
    internal static void FromTheWeb(string file) { try { File.WriteAllText(file + ":Zone.Identifier", "[ZoneTransfer]\r\nZoneId=3\r\n"); } catch (Exception e) when (e is IOException or NotSupportedException or UnauthorizedAccessException) { } }

    /// <summary>In a window of Beetle's own when it can show it, else in another program.</summary>
    public static async Task Open(Attachment a)
    {
        if (IsProgram(a.Name) && !(Reads(a.Name) && WebParts.There) || !Opening.File(a, () => Here.Do(() => With(a)))) await With(a);
    }

    /// <summary>In another program of this PC. One that is a program itself is only saved.</summary>
    public static async Task With(Attachment a)
    {
        if (IsProgram(a.Name)) { Say.Line($"“{a.Name}” is a program. Save it first if you trust who sent it.", "Save", () => Here.Do(() => Save(a))); return; }
        var file = await Fetch(a);
        if (!Start(file)) Say.Line("Nothing on this PC opens that kind of file.", "Show it", () => Reveal(file));
    }

    internal static bool Start(string file)
    {
        if (IsProgram(file)) return false;
        try { Process.Start(new ProcessStartInfo(file) { UseShellExecute = true }); return true; }
        catch (Exception e) when (e is System.ComponentModel.Win32Exception or InvalidOperationException) { return false; }
    }

    /// <summary>The other ways to open what is under the pointer, or <paramref name="sole"/> when that is nothing: for a menu.</summary>
    public static List<MenuItem> Ways(object? under, Attachment? sole = null)
    {
        Attachment? a = null;
        string? link = null;
        for (var x = under as DependencyObject; x is not null && a is null && link is null; x = LogicalTreeHelper.GetParent(x))
        {
            if (x is System.Windows.Documents.Hyperlink { Tag: string to }) link = to;
            if (x is FrameworkElement f) { a = f.DataContext as Attachment; break; }
        }
        if (link is null) a ??= sole;
        var all = new List<MenuItem>();
        if (a is { Kind: not "link" } && a.Url.Length > 0 && !IsProgram(a.Name)) all.Add(Item("Open with another program", "app-window", () => Here.Do(() => With(a))));
        link ??= a is null ? null : a.Kind == "link" ? a.Link ?? a.Url : OpenLinks.Briefcase(a);
        // Any other link opens there by itself.
        if (link is not null && OpenLinks.Wants(link, Here.Api.Base)) all.Add(Item("Open in browser", "arrow-square-out", () => Web.Open(link)));
        return all;
    }

    /// <summary>Those as a menu of its own, for a file or a link that is in no message's bubble.</summary>
    public static T WithWays<T>(this T e, Attachment a) where T : FrameworkElement
    {
        e.DataContext = a;
        e.ContextMenuOpening += (_, k) =>
        {
            if (Above<Bubble>(e) is not null) return;
            k.Handled = true;
            if (Ways(null, a) is { Count: > 0 } all) Float.AtPointer(Menu([.. all]), e, k.CursorLeft < 0);
        };
        return e;
    }

    public static async Task Save(Attachment a)
    {
        var d = new SaveFileDialog { FileName = SafeName(a.Name, a.Mime), Filter = "All files|*.*", OverwritePrompt = true };
        if (d.ShowDialog(Here.Shell) != true) return;
        var from = await Fetch(a);
        await Task.Run(() => File.Copy(from, d.FileName, true));
        FromTheWeb(d.FileName);
        Say.Line("Saved.", "Show it", () => Reveal(d.FileName));
    }

    public static void Reveal(string file)
    {
        try { Process.Start(new ProcessStartInfo("explorer.exe") { ArgumentList = { "/select,", file } }); } catch (System.ComponentModel.Win32Exception) { }
    }

    public static string IconOf(string name, string? mime = null)
    {
        var e = Path.GetExtension(name).ToLowerInvariant();
        var i = mime == "application/pdf" || e == ".pdf" ? "file-pdf" : e is ".zip" or ".7z" or ".rar" or ".gz" ? "file-zip" : e is ".doc" or ".docx" ? "file-doc" : e is ".xls" or ".xlsx" or ".csv" ? "file-xls" : e is ".ppt" or ".pptx" ? "file-ppt"
            : e is ".cs" or ".js" or ".ts" or ".py" or ".swift" or ".kt" or ".html" or ".css" or ".json" ? "file-code" : mime?.StartsWith("audio/", StringComparison.Ordinal) == true ? "file-audio" : mime?.StartsWith("video/", StringComparison.Ordinal) == true ? "file-video"
            : mime?.StartsWith("image/", StringComparison.Ordinal) == true ? "file-image" : mime?.StartsWith("text/", StringComparison.Ordinal) == true ? "file-text" : "file";
        return Skin.HasIcon(i) ? i : "file";
    }
}
