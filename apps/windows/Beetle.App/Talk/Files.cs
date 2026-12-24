using System.Diagnostics;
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
        var at = Path.Combine(Here.Hub.Places.Files, Places.Hash($"{Here.Hub.Session.Current?.AccountId}|{Address(a)}")[..16]);
        Directory.CreateDirectory(at);
        var file = Path.Combine(at, SafeName(a.Name, a.Mime));
        if (File.Exists(file)) return file;
        var temp = file + ".part";
        try
        {
            await using (var f = File.Create(temp)) await Here.Api.Download(Address(a), f, ct, (got, all) => { if ((all ?? a.Size) is > 0 and var n) part?.Invoke((double)got / n); });
            FromTheWeb(temp);
            File.Move(temp, file, true);
        }
        catch { try { File.Delete(temp); } catch (IOException) { } throw; }
        return file;
    }

    /// <summary>Marked as Windows marks a download, so that it and Office treat it with care.</summary>
    private static void FromTheWeb(string file) { try { File.WriteAllText(file + ":Zone.Identifier", "[ZoneTransfer]\r\nZoneId=3\r\n"); } catch (Exception e) when (e is IOException or NotSupportedException or UnauthorizedAccessException) { } }

    public static async Task Open(Attachment a)
    {
        if (IsProgram(a.Name)) { Say.Line($"“{a.Name}” is a program. Save it first if you trust who sent it.", "Save", () => Here.Do(() => Save(a))); return; }
        var file = await Fetch(a);
        try { Process.Start(new ProcessStartInfo(file) { UseShellExecute = true }); }
        catch (Exception e) when (e is System.ComponentModel.Win32Exception or InvalidOperationException) { Say.Line("Nothing on this PC opens that kind of file.", "Show it", () => Reveal(file)); }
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
