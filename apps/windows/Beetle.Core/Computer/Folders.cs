namespace Beetle.Core.Computer;

/// <summary>Where a path really is, so that "..", a link, another spelling or a different case never passes for a folder that was picked.</summary>
public sealed class Folders(string home, IReadOnlyList<string> beetle, bool? windows = null)
{
    private readonly bool _win = windows ?? OperatingSystem.IsWindows();
    public string Home { get; } = home;
    private StringComparison Case => _win ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
    // No name on Windows has one of these. "\??\" is another way to say "\\?\".
    private static readonly char[] Never = ['?', '*', '<', '>', '|', '"'];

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
            if (p.LastIndexOf(':') > 1 || p.IndexOfAny(Never) >= 0) return null;
        }
        try
        {
            if (!Path.IsPathRooted(p)) p = Path.Combine(from ?? Home, p);
            p = Path.GetFullPath(p);
        }
        catch (Exception e) when (e is ArgumentException or NotSupportedException or PathTooLongException) { return null; }
        // "NUL", "COM1": names that are devices wherever they are written.
        if (_win && p.StartsWith(@"\\", StringComparison.Ordinal)) return null;
        return p.Length > Path.GetPathRoot(p)?.Length ? Path.TrimEndingDirectorySeparator(p) : p;
    }

    /// <summary>Where it leads once every link on the way is followed. What is not there yet is where its folder leads.</summary>
    public string? Real(string? path, string? from = null) => Full(path, from) is { } p ? Where(p) : null;

    /// <summary>The same, as a program can be started in it: none takes a network's name for a folder, only its drive.</summary>
    public string? Place(string? path) => Real(path) is not { } p ? null : _win && p.StartsWith(@"\\", StringComparison.Ordinal) ? Full(path) : p;

    /// <summary>Whether what was found there is there still, and is the file that was opened: a link may have been put in its way since.</summary>
    internal bool Is(string found, Microsoft.Win32.SafeHandles.SafeFileHandle? opened = null) =>
        found.Equals(Where(found), Case) && (opened is null || !OperatingSystem.IsWindows() || found.Equals(Opened.Real(opened), Case));

    private string? Where(string p)
    {
        var rest = new Stack<string>();
        var at = p;
        while (!Path.Exists(at) && !Dangling(at))
        {
            if (Path.GetDirectoryName(at) is not { } up) return null;
            rest.Push(Path.GetFileName(at));
            at = up;
        }
        var found = OperatingSystem.IsWindows() ? Opened.Real(at) : Follow(at, 0);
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
    public bool Beetles(string? path) => Real(path) is not { } p || Own(p);
    private bool Own(string p) => beetle.Any(b => Under(p, Real(b) ?? b) || Under(Real(b) ?? b, p) && File.Exists(p));
    /// <summary>Whether what was found lies in Beetle's own things, or where logins are saved.</summary>
    internal bool Shut(string found) => Own(found) || Logged(found);

    // Where browsers and password managers keep saved logins: their data only, not the programs, which a build may start.
    // "*" is any ending: the number Windows gives an app from its Store.
    private static readonly string[] Logins =
    [
        .. new[] { @"Google\Chrome", @"Google\Chrome Beta", @"Google\Chrome Dev", @"Google\Chrome SxS", "Chromium", @"Microsoft\Edge", @"Microsoft\Edge Beta", @"Microsoft\Edge Dev", @"Microsoft\Edge SxS",
            @"BraveSoftware\Brave-Browser", @"BraveSoftware\Brave-Browser-Beta", @"BraveSoftware\Brave-Browser-Nightly", "Vivaldi", @"Yandex\YandexBrowser" }.Select(b => $@"AppData\Local\{b}\User Data"),
        @"AppData\Local\Packages\TheBrowserCompany.Arc_*", @"AppData\Roaming\Opera Software", @"AppData\Local\Opera Software",
        @"AppData\Roaming\Mozilla\Firefox", @"AppData\Local\Mozilla\Firefox", @"AppData\Local\Packages\Mozilla.Firefox_*", @"AppData\Roaming\librewolf", @"AppData\Roaming\zen", @"AppData\Roaming\Thunderbird",
        @"AppData\Local\1Password\data", @"AppData\Local\1Password\backups", @"AppData\Local\Packages\AgileBits.1Password_*", @"AppData\Roaming\Bitwarden", @"AppData\Local\Packages\8bitSolutionsLLC.bitwardendesktop_*",
        @"AppData\Roaming\KeePass", @"AppData\Roaming\KeePassXC", @"AppData\Local\KeePassXC", @"AppData\Roaming\Dashlane", @"AppData\Local\LastPass", @"AppData\LocalLow\LastPass", @"AppData\Roaming\NordPass",
        @"AppData\Roaming\Proton Pass", @"AppData\Local\Proton\Proton Pass", @"AppData\Local\Enpass", @"AppData\Local\Packages\SinewSoftwareSystems.EnpassPasswordManager_*", @"AppData\Local\RoboForm", @"AppData\Roaming\Keeper Password Manager",
    ];
    // And Windows itself. Programs need these to open what they sealed, so only files are refused there, not reading by a command.
    private static readonly string[] Secret =
    [
        @"AppData\Roaming\Microsoft\Credentials", @"AppData\Local\Microsoft\Credentials", @"AppData\Roaming\Microsoft\Protect", @"AppData\Local\Microsoft\Vault", @"AppData\Roaming\Microsoft\Vault",
    ];
    // The Start menu, what shells and git read as they start, and the folders of a person's own programs: what is put there runs later, by itself or by their own hand.
    private static readonly string[] Careful =
    [
        ".ssh", ".aws", ".gnupg", ".azure", ".kube", @"AppData\Roaming\Microsoft\Windows\Start Menu", @"Documents\PowerShell", @"Documents\WindowsPowerShell",
        // Where Documents really is, when OneDrive has taken it over.
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "PowerShell"), Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "WindowsPowerShell"),
        ".gitconfig", ".bashrc", ".bash_profile", ".bash_login", ".profile", ".zshrc", ".zprofile", ".zshenv", @"AppData\Local\Microsoft\WindowsApps", @"AppData\Local\Programs", @"AppData\Roaming\npm",
    ];

    private string At(string p) => Path.Combine(Home, _win ? p : p.Replace('\\', '/'));
    /// <summary>The browsers and password managers that are on this PC, by the folders of theirs that hold saved logins.</summary>
    public IReadOnlyList<string> Saved() => Logins.SelectMany(Found).Select(p => Real(p) ?? p).Distinct(_win ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal).ToList();
    private IEnumerable<string> Found(string s)
    {
        var p = At(s);
        if (!p.EndsWith('*')) return Directory.Exists(p) ? [p] : [];
        try { return Path.GetDirectoryName(p) is { } up && Directory.Exists(up) ? Directory.GetDirectories(up, Path.GetFileName(p)) : []; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; }
    }
    public bool Secrets(string? path) => Real(path) is not { } p || Logged(p);
    private bool Logged(string p) => Secret.Concat(Logins).Any(s => s.EndsWith('*') ? p.StartsWith(Path.Combine(Up(s), Path.GetFileName(At(s))[..^1]), Case) : Under(p, Real(At(s)) ?? At(s)));
    private string Up(string s) => Path.GetDirectoryName(At(s)) is { } up ? Real(up) ?? up : Home;
    /// <summary>Whether a folder has any of those in it, or is in one: not one to pick, as picking opens all of it.</summary>
    public bool HoldsSecrets(string? path) => Real(path) is not { } p || Logged(p) || Secret.Concat(Logins).Select(s => s.EndsWith('*') ? Up(s) : At(s)).Any(s => Under(Real(s) ?? s, p));
    /// <summary>Keys and what starts by itself: asked for each time, also when the rest of the part is always allowed.</summary>
    public bool NeedsCare(string? path) => Real(path) is not { } p || Careful.Any(s => Under(p, Real(At(s)) ?? At(s)));
    /// <summary>Where a path really leads, when it is somewhere else than it says. That the home folder itself is reached by a link is nothing to say.</summary>
    public string? Leads(string? path)
    {
        if (Place(path) is not { } to || Full(path) is not { } said) return null;
        if (Under(said, Home) && Real(Home) is { } home) said = Path.GetFullPath(Path.Combine(home, Path.GetRelativePath(Home, said)));
        return to.Equals(said, StringComparison.OrdinalIgnoreCase) ? null : to;
    }
    /// <summary>Whether a folder has any of that in it, or is in one: no folder for commands that nobody is asked about, as what they put there would run later without its bounds.</summary>
    public bool HoldsCareful(string? path) => Real(path) is not { } p || NeedsCare(path) || Careful.Any(s => Under(Real(At(s)) ?? At(s), p));
}
