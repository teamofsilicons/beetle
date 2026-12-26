using System.Security.Cryptography;
using System.Text;

namespace Beetle.Core;

/// <summary>Seals what must not lie about in the clear. On Windows this is DPAPI, for this Windows account only.</summary>
public interface ISeal
{
    byte[] Seal(byte[] plain);
    /// <summary>Null when it was not sealed here (another account, another PC, or changed since).</summary>
    byte[]? Open(byte[] kept);
}

/// <summary>The sign-in: Beetle's session id for this PC, bound to the Beetle it came from.</summary>
public sealed record SignIn(string Base, string Sid, string AccountId)
{
    /// <summary>One from before Beetle's server had an address of its own is of that same server.</summary>
    public static SignIn? From(J j) => j.So("base") is { } b && j.So("sid") is { } s ? new(b == Endpoints.Before ? Endpoints.Live : b, s, j.S("accountId")) : null;
    public J Json => J.Obj(("base", Base), ("sid", Sid), ("accountId", AccountId));
    /// <summary>What an account's own folders on this PC are called. They keep the name they got when Beetle had one address.</summary>
    public string Name => Places.Hash($"{(Base == Endpoints.Live ? Endpoints.Before : Base)}|{AccountId}")[..32];
    /// <summary>The same person at the same Beetle, whichever sign-in of theirs it is.</summary>
    public bool Same(SignIn? o) => o is not null && (o.Base, o.AccountId) == (Base, AccountId);
    // Never in a log or an error by accident.
    public override string ToString() => $"SignIn({Base}, {AccountId})";
}

/// <summary>Where Beetle keeps its things on this PC. One folder, private to the account.</summary>
public sealed class Places(string root)
{
    public string Root { get; } = root;
    /// <summary>What no command a silicon runs may read: the sign-in, who may do what, the log.</summary>
    public string Private => Made(Path.Combine(Root, "Private"));
    public string Cache => Made(Path.Combine(Root, "Cache"));
    public string Drafts => Made(Path.Combine(Private, "Drafts"));
    public string Files => Made(Path.Combine(Root, "Files"));
    /// <summary>What Windows' web view needs a folder for. Beside the rest, and nothing of the carbon's is kept in it.</summary>
    public string Web => Made(Root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + " web view");

    private static string Made(string dir) { Directory.CreateDirectory(dir); return dir; }

    /// <summary>Takes away what is in a folder. A file that a program has open stays, and goes the next time.</summary>
    public static void Empty(string dir)
    {
        try
        {
            foreach (var d in Directory.GetDirectories(dir)) { if (new DirectoryInfo(d).LinkTarget is null) Empty(d); try { Directory.Delete(d); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }
            foreach (var f in Directory.GetFiles(dir)) try { File.Delete(f); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    public static string Hash(string text) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text))).ToLowerInvariant();

    /// <summary>Written whole or not at all.</summary>
    public static bool Write(string file, byte[] data)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            var tmp = $"{file}.{Guid.NewGuid():N}.tmp";
            File.WriteAllBytes(tmp, data);
            File.Move(tmp, file, true);
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return false; }
    }

    public static byte[]? Read(string file)
    {
        try { return File.ReadAllBytes(file); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }
}

public sealed class SessionStore(Places places, ISeal seal)
{
    private readonly object _lock = new();
    private SignIn? _now;
    private bool _loaded;
    // Started for another Beetle, it has a sign-in of its own there, and the one here stays as it is.
    private string FilePath => Path.Combine(places.Private, Endpoints.Told is { } b && b != Endpoints.Live ? "sign-in-" + Places.Hash(b)[..16] : "sign-in");

    public event Action? Changed;

    public SignIn? Current
    {
        get
        {
            lock (_lock)
            {
                if (_loaded) return _now;
                _loaded = true;
                if (Places.Read(FilePath) is { } kept && seal.Open(kept) is { } plain && J.Parse(plain) is { } j) _now = SignIn.From(j);
                return _now;
            }
        }
    }

    public void Save(SignIn value)
    {
        lock (_lock) { _now = value; _loaded = true; Places.Write(FilePath, seal.Seal(value.Json.Utf8())); }
        Changed?.Invoke();
    }

    public void Clear()
    {
        lock (_lock) { _now = null; _loaded = true; try { File.Delete(FilePath); } catch (IOException) { } }
        Changed?.Invoke();
    }
}

/// <summary>Small things the app remembers on this PC. Nothing here is secret.</summary>
public sealed class Prefs
{
    private readonly string _file;
    private readonly object _lock = new();
    private J _all;

    public Prefs(Places places)
    {
        _file = Path.Combine(places.Private, "settings.json");
        _all = Places.Read(_file) is { } b ? J.Parse(b) ?? J.Obj() : J.Obj();
        if (!_all.IsObject) _all = J.Obj();
    }

    /// <summary>Null or nothing takes it out.</summary>
    [System.Diagnostics.CodeAnalysis.AllowNull]
    public J this[string key]
    {
        get { lock (_lock) return _all[key]; }
        set { lock (_lock) { _all = _all.With(key, value is null || value.IsNull ? null : value); Places.Write(_file, _all.Utf8(true)); } }
    }

    public bool On(string key, bool otherwise = false) => this[key].Flag ?? otherwise;

    /// <summary>This install's own id, sent with the PC's registration: one per install, never reused.</summary>
    public string DeviceId
    {
        get
        {
            if (this["device_id"].Text is { Length: >= 8 } v) return v;
            var made = "win-" + Guid.NewGuid().ToString("N");
            this["device_id"] = made!;
            return made;
        }
    }

    private static readonly string[] OfTheAccount = ["me", "rail", "features", "inbox_seq", "inbox_up", "recording_consent", "call_notice", "call_notice_by", "ask_key", "desktop_widgets", "rules", "phone", Access.Kept];
    public void ClearForSignOut() { foreach (var k in OfTheAccount) this[k] = J.Null; }
}

/// <summary>Signing in: the browser does it, and hands this app a one-time code only it can use (server/auth.js).</summary>
public sealed class SignInFlow
{
    /// <summary>The link Beetle sends the browser back to. The phone apps' own name, which Beetle already knows.</summary>
    public const string Scheme = "com.teamofsilicons.beetle";

    public string Verifier { get; } = Base64Url(RandomNumberGenerator.GetBytes(48));
    public string Challenge => Base64Url(SHA256.HashData(Encoding.ASCII.GetBytes(Verifier)));

    public string Address(string server) => $"{server}/auth/app?app={Scheme}&challenge={Challenge}";

    /// <summary>What a link back to the app carries: a code, or why there is none.</summary>
    public static (string? Code, string? Problem) Read(string? link)
    {
        if (link is null || !Uri.TryCreate(link, UriKind.Absolute, out var u) || !u.Scheme.Equals(Scheme, StringComparison.OrdinalIgnoreCase)) return (null, null);
        if (!u.Host.Equals("signed-in", StringComparison.OrdinalIgnoreCase)) return (null, null);
        var q = Query(u.Query);
        return (q.GetValueOrDefault("code").OrNull(), q.ContainsKey("error") ? q.GetValueOrDefault("message").OrNull() ?? "The sign-in did not finish." : null);
    }

    public static Dictionary<string, string> Query(string query)
    {
        var o = new Dictionary<string, string>();
        foreach (var part in query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var at = part.IndexOf('=');
            if (at < 0) o[Uri.UnescapeDataString(part)] = "";
            else o[Uri.UnescapeDataString(part[..at])] = Uri.UnescapeDataString(part[(at + 1)..].Replace('+', ' '));
        }
        return o;
    }

    private static string Base64Url(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
