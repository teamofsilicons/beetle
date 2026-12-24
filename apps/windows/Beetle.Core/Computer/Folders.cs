namespace Beetle.Core.Computer;

/// <summary>Where a path really is, so that "..", a link or a different case never passes for a folder that was picked.</summary>
public sealed class Folders(string home, IReadOnlyList<string> beetle, bool? windows = null, Func<string, string?>? real = null)
{
    private readonly bool _win = windows ?? OperatingSystem.IsWindows();
    public string Home { get; } = home;
    private StringComparison Case => _win ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;

    /// <summary>The path in one form, with "~" and what it is relative to filled in. Null for one that is no plain path of a file or folder.</summary>
    public string? Full(string? path, string? from = null)
    {
        var p = path?.Trim();
        if (string.IsNullOrEmpty(p) || p.Contains('\0')) return null;
        if (p == "~") p = Home;
        else if (p.StartsWith("~/", StringComparison.Ordinal) || p.StartsWith("~\\", StringComparison.Ordinal)) p = Path.Combine(Home, p[2..]);
        if (_win)
        {
            p = p.Replace('/', '\\');
            // Devices, pipes and other people's machines are no folders of this PC; a colon later on names a file's hidden stream.
            if (p.StartsWith(@"\\", StringComparison.Ordinal)) return null;
            if (p.Length > 1 && p[1] == ':' && (p.Length == 2 || p[2] != '\\')) return null;
            if (p.LastIndexOf(':') > 1) return null;
        }
        try
        {
            if (!Path.IsPathRooted(p)) p = Path.Combine(from ?? Home, p);
            p = Path.GetFullPath(p);
        }
        catch (Exception e) when (e is ArgumentException or NotSupportedException or PathTooLongException) { return null; }
        return p.Length > Path.GetPathRoot(p)?.Length ? Path.TrimEndingDirectorySeparator(p) : p;
    }

    /// <summary>Where it leads once every link on the way is followed. What is not there yet is where its folder leads.</summary>
    public string? Real(string? path, string? from = null)
    {
        if (Full(path, from) is not { } p) return null;
        var rest = new Stack<string>();
        var at = p;
        while (!Path.Exists(at) && !Dangling(at))
        {
            if (Path.GetDirectoryName(at) is not { } up) return null;
            rest.Push(Path.GetFileName(at));
            at = up;
        }
        var found = real is not null ? real(at) : Follow(at, 0);
        if (found is null) return null;
        foreach (var r in rest) found = Path.Combine(found, r);
        return found;
    }

    private static bool Dangling(string p) { try { return new FileInfo(p).LinkTarget is not null; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return true; } }

    private static string? Follow(string p, int depth)
    {
        if (depth > 40) return null;
        var root = Path.GetPathRoot(p)!;
        var at = root;
        foreach (var part in p[root.Length..].Split(Path.DirectorySeparatorChar, StringSplitOptions.RemoveEmptyEntries))
        {
            at = Path.Combine(at, part);
            string? target;
            try { target = new FileInfo(at).LinkTarget; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
            if (target is null) continue;
            at = Follow(Path.GetFullPath(Path.Combine(Path.GetDirectoryName(at)!, target)), depth + 1) ?? "";
            if (at.Length == 0) return null;
        }
        return at;
    }

    private bool Under(string p, string folder)
    {
        folder = Path.TrimEndingDirectorySeparator(folder);
        return p.Equals(folder, Case) || p.StartsWith(folder + Path.DirectorySeparatorChar, Case);
    }

    /// <summary>Whether it is in one of the folders the person picked, wherever its links lead.</summary>
    public bool Inside(string? path, IEnumerable<string> folders)
    {
        if (Real(path) is not { } p) return false;
        return folders.Any(f => Real(f) is { } r && r != Path.GetPathRoot(r) && Under(p, r));
    }

    /// <summary>Beetle's own things on this PC: never a silicon's, whatever was allowed.</summary>
    public bool Beetles(string? path) => Real(path) is not { } p || beetle.Any(b => Under(p, Real(b) ?? b) || Under(Real(b) ?? b, p) && File.Exists(p));

    // Where Windows and browsers keep passwords and keys, and what starts by itself at sign-in.
    private static readonly string[] Secret =
    [
        @"AppData\Roaming\Microsoft\Credentials", @"AppData\Local\Microsoft\Credentials", @"AppData\Roaming\Microsoft\Protect", @"AppData\Local\Microsoft\Vault", @"AppData\Roaming\Microsoft\Vault",
        @"AppData\Local\Google\Chrome\User Data", @"AppData\Local\Microsoft\Edge\User Data", @"AppData\Roaming\Mozilla\Firefox\Profiles", @"AppData\Local\BraveSoftware",
    ];
    private static readonly string[] Careful = [".ssh", ".aws", ".gnupg", ".azure", ".kube", @"AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup", @"Documents\PowerShell", @"Documents\WindowsPowerShell"];

    private string At(string p) => Path.Combine(Home, _win ? p : p.Replace('\\', '/'));
    public bool Secrets(string? path) => Real(path) is not { } p || Secret.Any(s => Under(p, Real(At(s)) ?? At(s)));
    /// <summary>Keys and what starts by itself: asked for each time, also when the rest of the part is always allowed.</summary>
    public bool NeedsCare(string? path) => Real(path) is not { } p || Careful.Any(s => Under(p, Real(At(s)) ?? At(s)));
}
