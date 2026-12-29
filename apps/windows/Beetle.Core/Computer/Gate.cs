using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Beetle.Core.Computer;

/// <summary>A thing a silicon asked this PC for: a command, a click, a file, or a terminal.</summary>
public sealed record Job(string Id, string Kind, string Part, J Args, string Why, Who Silicon, bool AsksThere, int? Timeout, bool Background, long Have)
{
    public bool IsTerminal => Kind == "terminal";
    /// <summary>"phone": they said yes there while this PC did not hear it.</summary>
    public string? Approved { get; init; }
    /// <summary>What was chosen for its part, as Beetle has it.</summary>
    public string? Choice { get; init; }
    /// <summary>What opening an app would start, where that is not a program that only an installer could have put there.</summary>
    public string? Really { get; init; }
    /// <summary>What the number in it stands for, as it was shown last.</summary>
    public string? On { get; init; }

    public static Job From(J j) => new(j.S("id"), j.S("kind"), Gate.PartOf(j.S("kind")) ?? "", j["args"], j.S("why"), new Who(j["silicon"]), j.S("needs") == "ask", j.Io("timeout"), j.B("background"), j.Lo("have") ?? 0) { Approved = j.Said("approved"), Choice = j.Said("choice") };

    public static Job Open(J j) => new(j.S("id"), "terminal", Parts.Terminal,
        J.Obj(("name", j.So("name")), ("cwd", j.So("cwd")), ("shell", j.So("shell")), ("cols", j.Io("cols")), ("rows", j.Io("rows"))),
        j.S("why"), new Who(j["silicon"]), j.S("needs") == "ask", null, true, j.Lo("have") ?? 0) { Approved = j.Said("approved"), Choice = j.Said("choice") };

    /// <summary>What it is, in one line: the exact command, never a summary of it.</summary>
    public string What => Kind switch
    {
        "terminal" => $"Open a terminal{(Args.Said("name") is { } n ? $" “{n}”" : "")}",
        "run" => Args.S("command"),
        "screenshot" => Args.Said("app") is { } a ? $"Take a picture of {a}" : "Take a picture of the screen",
        "open" => $"Open {Args.Said("url") ?? Args.S("app")}",
        "app.list" => "See which apps are open", "app.focus" => $"Bring {Args.S("app")} to the front", "app.quit" => $"Quit {Args.S("app")}",
        "window.list" => "See which windows are open", "ui.tree" => $"See what {Args.S("app")} shows",
        "ui.act" => $"{(Args.S("action") is { Length: > 0 } x ? char.ToUpperInvariant(x[0]) + x[1..] : "Press")} “{Args.S("target")}” in {Args.S("app")}{(Args.Said("text") is { } t ? $": {t}" : "")}",
        "clipboard.read" => "Read what you copied", "clipboard.write" => $"Copy “{Args.S("text")}”",
        "script.run" => Args.S("text"),
        "file.list" => $"List {Args.S("path")}", "file.read" => $"Read {Args.S("path")}", "file.write" => $"{(Args.B("append") ? "Add to" : "Write")} {Args.S("path")}",
        "file.push" => $"Save {Args.Said("name") ?? "a file"} as {Args.S("path")}", "file.pull" => $"Send {Args.S("path")}",
        _ => Kind,
    };

    /// <summary>All of what a yes is given to: with what is typed into it, what a file will say, and what an app's name leads to.</summary>
    public string Whole => Kind switch
    {
        "run" when Args.So("stdin") is { Length: > 0 } s => $"{What}\n\nThis is typed into it:\n{s}",
        "file.write" => Args.S("text") is { Length: > 0 } t ? $"{What}\n\n{t}" : $"{What}\n\n(nothing in it)",
        "file.push" when Args.Lo("size") is { } n => $"{What} ({Words.Bytes(n)})",
        "ui.act" when On is { } o => $"{What}\n\nThat is:\n{o}",
        "open" when Really is { } r => $"{What}\n\nThat starts:\n{r}",
        _ => What,
    };

    private const int Most = 60_000;
    /// <summary>The same, as it is put before the person. Marks that turn or hide letters are written out, so that nothing reads as what it is not; what does not fit is counted.</summary>
    public string Shown
    {
        get
        {
            var all = string.Concat(Whole.ReplaceLineEndings("\n").EnumerateRunes().Select(r => r.Value is '\n' or '\t' || !Rune.IsControl(r) && Rune.GetUnicodeCategory(r) is not (UnicodeCategory.Format or UnicodeCategory.LineSeparator or UnicodeCategory.ParagraphSeparator) || r.Value == 0x200D ? r.ToString() : $"⟨U+{r.Value:X4}⟩"));
            if (all.Length <= Most) return all;
            var end = char.IsHighSurrogate(all[Most - 1]) ? Most - 1 : Most;
            return $"{all[..end]}\n\n… and {(all.Length - end).ToString("N0", CultureInfo.InvariantCulture)} more characters that are not shown.";
        }
    }

    public string? Folder => Args.Said("cwd");
    public bool IsCommand => Kind is "run" or "script.run";
}

public enum Verdict { Run, Ask, Refuse }

public sealed record Ruling(Verdict Verdict, string? Reason = null, Grant? Grant = null)
{
    /// <summary>What it starts can change files only in these folders. It can still read others.</summary>
    public List<string>? Confine { get; init; }
}

/// <summary>
/// Whether a job may run on this PC. The server checked already; this checks again, against what was
/// chosen here, and trusts nothing the job says about itself. A part that is denied refuses, and one that
/// nothing was chosen for asks.
/// </summary>
public sealed class Gate(Permissions permissions, Folders folders, Func<bool> elevated)
{
    private static readonly Dictionary<string, string> Kinds = new()
    {
        ["terminal"] = Parts.Terminal, ["run"] = Parts.Terminal, ["screenshot"] = Parts.Screen,
        ["open"] = Parts.Control, ["app.list"] = Parts.Control, ["app.focus"] = Parts.Control, ["app.quit"] = Parts.Control, ["window.list"] = Parts.Control, ["ui.tree"] = Parts.Control, ["ui.act"] = Parts.Control,
        ["clipboard.read"] = Parts.Clipboard, ["clipboard.write"] = Parts.Clipboard, ["script.run"] = Parts.Automation,
        ["file.list"] = Parts.Files, ["file.read"] = Parts.Files, ["file.write"] = Parts.Files, ["file.push"] = Parts.Files, ["file.pull"] = Parts.Files,
    };

    public static string? PartOf(string kind) => Kinds.GetValueOrDefault(kind);

    public Ruling Check(Job job)
    {
        if (PartOf(job.Kind) is not { } part)
            return Refuse(job.Kind.StartsWith("shortcut.", StringComparison.Ordinal) ? "Shortcuts are the Mac’s. On Windows, run a PowerShell script instead." : $"This PC does not know “{Words.Clip(job.Kind, 30)}”.");
        if (elevated()) return Refuse("Beetle was started as administrator, so it runs nothing for anyone. Start it again the usual way.");
        if (permissions.Off) return Refuse("Everything is off on this PC.");
        if (job.Silicon.Id.Length == 0) return Refuse("Nobody says who asks.");
        if (permissions.Denied(job.Silicon, part) || job.Choice == Choices.Deny) return Refuse(Denied(part));
        var grant = permissions.For(job.Silicon, part);
        if (Never(job) is { } why) return Refuse(why);

        var ask = grant is null || grant.Level == Level.Ask || job.AsksThere || job.Really is not null;
        // A script is a whole PowerShell, and no folder holds it: without a tap it takes a terminal that is allowed just as far.
        if (part == Parts.Automation && permissions.For(job.Silicon, Parts.Terminal)?.Level != Level.Always) ask = true;
        string? place = job.Part switch { Parts.Files => job.Args.S("path"), Parts.Terminal => job.Folder ?? (grant?.Level == Level.Folders ? grant.Folders[0] : "~"), _ => null };
        if (place is not null)
        {
            if (folders.Real(place) is null) return Refuse($"{place} is not a folder or file of this PC.");
            if (folders.Beetles(place)) return Refuse("Beetle’s own files are out of reach.");
            if (part == Parts.Files && folders.Secrets(place)) return Refuse("Passwords and browser profiles are out of reach.");
            if (grant?.Level == Level.Folders && !folders.Inside(place, grant.Folders)) ask = true;
            if (part == Parts.Files && folders.NeedsCare(place)) ask = true;
        }
        // In the folders they picked, Windows lets it change nothing else. Outside of them each command was looked at by the person.
        var confine = part == Parts.Terminal && grant?.Level == Level.Folders ? grant.Folders : null;
        return new Ruling(ask ? Verdict.Ask : Verdict.Run, null, grant) { Confine = confine };
    }

    /// <summary>What a silicon hears of a part that was denied to it.</summary>
    public static string Denied(string part) => $"They denied you {Parts.Name(part)} on this PC. Only they can change that, so don’t ask again.";

    private static Ruling Refuse(string why) => new(Verdict.Refuse, why);

    // ---------- what nobody can allow ----------

    private static readonly Regex Raise = new(
        @"(^|[\s;&|(""'`])(runas|gsudo|psexec(64)?|nsudo|elevate|doas)(\.exe)?([\s""'/]|$)|[\\/](runas|gsudo|psexec(64)?|nsudo)(\.exe)?([\s""']|$)|[\\/](elevate|doas|sudo)\.exe([\s""']|$)|(^|[;&|(]\s*|\n\s*)sudo(\.exe)?\s|-verb[\s:]+['""]?runas|\bverb\s*=\s*['""]?runas|shellexecute[^\n]{0,200}runas|schtasks[^\n]{0,400}/r[ul]\s+['""]?(system|highest|nt authority)|-runlevel\s+highest|new-service\b|sc(\.exe)?\s+create\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    /// <summary>Why a command never runs, or null. A second look only: what holds is how Windows starts it (without any administrator's right).</summary>
    public static string? Raised(string command) => Raise.IsMatch(command) ? "Nothing runs as administrator from Beetle." : null;

    // Beetle's own windows, and the places where permissions and passwords live.
    private static readonly Regex Guarded = new(
        @"^(silicon[ .-]?)?beetle(\.app)?$|^(credential ?manager|user account control|windows security|consent|credentialuibroker|logonui|lockapp|securityhealth\w*|lsass|1password|bitwarden|keepass\w*|lastpass|dashlane)$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    // Terminals, what runs a script or any program by its name (Explorer's address bar, the Start menu and its search do), and Windows' own settings.
    private static readonly Regex Shells = new(
        @"^((windows ?)?terminal|wt|command prompt|cmd|(windows )?powershell(_ise| ise)?( \(x86\))?|powershell \d.*|pwsh|conhost|openconsole|wsl|bash|git[ -](bash|cmd)|mintty|alacritty|wezterm(-gui)?|hyper|tabby|putty|run|"
        + @"explorer|(windows|file) explorer|start|startmenuexperiencehost|search(host|app|ui)?|(windows )?shell ?experience ?host|shellhost|mshta|[wc]script|rundll32|"
        + @"taskmgr|task manager|regedit|registry editor|mmc|control panel|control|gpedit|secpol|taskschd|task scheduler|services|systemsettings|settings)$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private static string Bare(string app) { var a = Path.GetFileName(app.Trim().Replace('\\', '/')); return a.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? a[..^4] : a; }

    /// <summary>Why an app is out of reach, or null. Asked again with the real name of the process a window belongs to.</summary>
    public static string? OutOfReach(string app, bool act)
    {
        var a = Bare(app);
        if (Guarded.IsMatch(a)) return $"{a} is out of reach: only the person changes permissions and passwords.";
        return act && Shells.IsMatch(a) ? $"{a} is not one to use this way: it starts programs or changes Windows’ own settings, which takes more than this permission." : null;
    }

    private static string? Never(Job job)
    {
        switch (job.Kind)
        {
            case "run": return job.Args.S("command").IsBlank() ? "There is no command in it." : Raised(job.Args.S("command"));
            case "script.run":
                if (job.Args.S("language") is not ("powershell" or "")) return "This PC runs PowerShell scripts, not AppleScript.";
                return job.Args.S("text").IsBlank() ? "There is no script in it." : Raised(job.Args.S("text"));
            case "open" when job.Args.Said("url") is { } url:
                return Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme is "http" or "https" or "mailto" ? null : "Only a web address opens this way.";
            case "open": case "app.focus": case "app.quit": case "ui.act": return job.Args.S("app").IsBlank() ? "Which app?" : OutOfReach(job.Args.S("app"), true);
            case "ui.tree": return job.Args.S("app").IsBlank() ? "Which app?" : OutOfReach(job.Args.S("app"), false);
            case "terminal": return job.Args.Said("shell") is { } s && Shell(s) is null ? $"There is no shell called “{Words.Clip(s, 40)}” here. Use pwsh, powershell, cmd or wsl." : null;
            default: return null;
        }
    }

    /// <summary>The shell meant by a name: never a program of the silicon's choosing.</summary>
    public static string? Shell(string? name) => Bare(name ?? "").ToLowerInvariant() switch
    {
        "" or "default" => "", "pwsh" or "powershell 7" or "powershell7" => "pwsh", "powershell" or "windows powershell" => "powershell", "cmd" or "command prompt" => "cmd", "wsl" or "bash" or "zsh" or "sh" => "wsl", _ => null,
    };
}

/// <summary>What commands get of Beetle's environment: everything but what looks like a secret, unless the person listed it.</summary>
public static class SafeEnvironment
{
    private static readonly Regex Looks = new(@"(^|_)(TOKEN|SECRET|PASSWORD|PASSWD|PWD|PASS|PASSPHRASE|CREDENTIALS?|APIKEY|KEY|PAT|AUTH|COOKIE|SESSION|SID|DSN|CONNECTION_?STRING)(_|$)|(TOKEN|SECRET|PASSWORD|APIKEY|API_KEY|ACCESS_KEY|PRIVATE_KEY)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex Value = new(@"^(gh[pousr]_|github_pat_|sk-|xox[abprs]-|AKIA|eyJ[\w-]+\.|glpat-|npm_|-----BEGIN)|://[^/\s:@]+:[^/\s@]+@", RegexOptions.CultureInvariant);
    private static readonly HashSet<string> Fine = new(StringComparer.OrdinalIgnoreCase) { "SESSIONNAME", "PWD", "OLDPWD" };

    public static bool LooksSecret(string name, string value) => !Fine.Contains(name) && (Looks.IsMatch(name) || Value.IsMatch(value));

    public static Dictionary<string, string> For(IEnumerable<KeyValuePair<string, string>> all, IReadOnlyCollection<string> passed)
    {
        var o = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var (k, v) in all)
        {
            // Beetle's own, and what .NET was told for it, are nobody else's business.
            if (k.Length == 0 || k.StartsWith("BEETLE_", StringComparison.OrdinalIgnoreCase) || k.StartsWith("DOTNET_", StringComparison.OrdinalIgnoreCase) && !passed.Contains(k, StringComparer.OrdinalIgnoreCase)) continue;
            if (LooksSecret(k, v) && !passed.Contains(k, StringComparer.OrdinalIgnoreCase)) continue;
            o[k] = v;
        }
        return o;
    }
}
