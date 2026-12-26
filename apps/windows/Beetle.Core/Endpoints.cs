namespace Beetle.Core;

/// <summary>
/// Every address on the web this app knows. No other file spells one out.
/// <para>
/// Each can be another one without a new build. What wins, in this order: <c>--beetle-backend-url &lt;url&gt;</c> when Beetle is started,
/// SILICON_BEETLE_BACKEND_URL in its environment, the saved setting <see cref="Setting"/> ("Another Beetle" on the sign-in page), and what
/// is written here. Only https, or a Beetle on this PC; anything else counts as not said.
/// </para>
/// </summary>
public static class Endpoints
{
    private const string Company = "teamofsilicons.com";

    /// <summary>Beetle's server: all the app asks for, with the sign-in.</summary>
    public const string Live = "https://backend.beetle." + Company;
    /// <summary>
    /// Beetle's one address before its server had its own. Nothing is asked of it: what was kept on this PC then, the sign-in
    /// and unsent words, has it in its name (<see cref="SignIn"/>).
    /// </summary>
    public const string Before = "https://beetle." + Company;
    public const string Setting = "beetle-backend-url";

    /// <summary>The Beetle this one was started for, when it was told: <see cref="Setting"/> as a flag or in the environment.</summary>
    public static string? Told => At(Setting);
    /// <summary>Draws the picture of whoever has set none.</summary>
    public static string Iris => At("iris-url") ?? "https://iris." + Company;

    /// <summary>
    /// The pages of the Beetle whose server this is: what a person opens in a browser, and the viewer in a document's window. A server
    /// is at "backend." before its pages' name; one on this PC has them on the port after its own (tools/dev/run.mjs).
    /// </summary>
    public static string Page(string server)
    {
        if (At("beetle-url") is { } told) return told;
        if (!Uri.TryCreate(server, UriKind.Absolute, out var u)) return server;
        if (u.Host.StartsWith("backend.", StringComparison.OrdinalIgnoreCase)) return Address(u.Scheme, u.Host["backend.".Length..], u);
        return u.IsLoopback && !u.IsDefaultPort ? $"{u.Scheme}://{u.Host}:{u.Port + 1}" : server;
    }

    // ---------- the other apps' ----------

    private static readonly string[] Services = ["briefcase", "write", "calc", "dm", "ring"];

    /// <summary>Which of the Silicon services has this host; null for any other.</summary>
    public static string? Service(string host)
    {
        var h = host.ToLowerInvariant();
        return IsBriefcaseServer(h) ? "briefcase" : Services.FirstOrDefault(s => h == Host(At(s + "-url") ?? $"https://{s}.{Company}"));
    }

    /// <summary>Briefcase's server, whose links to public files are in messages; those from before it was "backend." too.</summary>
    public static bool IsBriefcaseServer(string host) => host.ToLowerInvariant() is var h && (h == Host(At("briefcase-backend-url") ?? "https://backend.briefcase." + Company) || h == "api.briefcase." + Company);

    // ---------- what is said ----------

    private static Dictionary<string, string> _said = [];

    /// <summary>Before anything asks for an address.</summary>
    public static void Say(IReadOnlyList<string> args, IEnumerable<KeyValuePair<string, string>> environment)
    {
        var said = new Dictionary<string, string>();
        foreach (var (key, value) in environment)
            if (key.StartsWith("SILICON_", StringComparison.OrdinalIgnoreCase) && key.EndsWith("_URL", StringComparison.OrdinalIgnoreCase) && Checked(value) is { } v) said[key["SILICON_".Length..].ToLowerInvariant().Replace('_', '-')] = v;
        for (var i = 0; i < args.Count; i++)
        {
            if (!args[i].StartsWith("--", StringComparison.Ordinal)) continue;
            var (name, at) = (args[i][2..], args[i].IndexOf('='));
            var value = at > 0 ? args[i][(at + 1)..] : i + 1 < args.Count ? args[i + 1] : "";
            if (at > 0) name = args[i][2..at];
            if (name.EndsWith("-url", StringComparison.Ordinal) && Checked(value) is { } v) said[name] = v;
        }
        _said = said;
    }

    private static string? At(string name) => _said.GetValueOrDefault(name);

    /// <summary>An address as it is kept: a scheme, a host and a port, and nothing after them. Null for anything else.</summary>
    public static string? Checked(string? url)
    {
        if (!Uri.TryCreate(url?.Trim(), UriKind.Absolute, out var u) || u.Host.Length == 0 || u.UserInfo.Length > 0 || u.Query.Length > 0 || u.Fragment.Length > 0 || u.AbsolutePath != "/") return null;
        return u.Scheme == "https" || u.Scheme == "http" && u.IsLoopback ? Address(u.Scheme, u.Host, u) : null;
    }

    private static string Address(string scheme, string host, Uri from) => $"{scheme}://{host}{(from.IsDefaultPort ? "" : $":{from.Port}")}";
    private static string Host(string url) => Uri.TryCreate(url, UriKind.Absolute, out var u) ? u.Host.ToLowerInvariant() : "";
}
