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
    /// <summary>Whose it is for good: an organization can give a name to somebody else later. Null, one from before this was kept.</summary>
    public string? Uuid { get; init; }
    /// <summary>What its folders are called, where that isn't made of its name: it has another name now, or its name was somebody else's before.</summary>
    public string? Folder { get; init; }

    public static SignIn? From(J j) => j.So("base") is { } b && j.So("sid") is { } s ? new(b, s, j.S("accountId")) { Uuid = j.Said("uuid"), Folder = j.Said("folder") is { } f && Places.Fits(f) ? f : null } : null;
    public J Json => J.Obj(("base", Base), ("sid", Sid), ("accountId", AccountId), ("uuid", Uuid), ("folder", Folder));
    /// <summary>What an account's own folders on this PC are called.</summary>
    public string Name => Folder ?? NameOf(Base, AccountId);
    internal static string NameOf(string from, string id) => Places.Hash($"{from}|{id}")[..32];
    /// <summary>The same person at the same Beetle, whichever sign-in of theirs it is.</summary>
    public bool Same(SignIn? o) => o is not null && o.Base == Base && (Uuid is { } a && o.Uuid is { } b ? a == b : o.AccountId == AccountId);
    /// <summary>This very sign-in, whatever has been learned of its account meanwhile.</summary>
    public bool Is(SignIn? o) => o is not null && (o.Base, o.Sid) == (Base, Sid);
    // Never in a log or an error by accident.
    public override string ToString() => $"SignIn({Base}, {AccountId})";
}

/// <summary>Where Beetle keeps its things on this PC. One folder, private to the person at it; in it each account they are signed in with has folders of its own.</summary>
/// <param name="account">What one account's folders are called (<see cref="SignIn.Name"/>). Without: what is of this PC.</param>
public sealed class Places(string root, string? account = null)
{
    public string Root { get; } = root;
    public string? Account { get; } = account;
    /// <summary>What no command a silicon runs may read: the sign-ins, who may do what, the log.</summary>
    public string Private => Made(Path.Combine(Root, "Private"));
    /// <summary>The same, of this account alone.</summary>
    public string Own => Account is null ? Private : Made(Path.Combine(Private, "Accounts", Account));
    public string Cache => Mine("Cache");
    public string Drafts => Made(Path.Combine(Private, "Drafts"));
    public string Files => Mine("Files");
    private string Mine(string what) => Made(Account is null ? Path.Combine(Root, what) : Path.Combine(Root, what, Account));

    public Places Of(SignIn who) => new(Root, who.Name);
    public Places Device => Account is null ? this : new(Root);
    /// <summary>Whether this can be what an account's folders are called.</summary>
    internal static bool Fits(string name) => name.Length == 32 && name.All(char.IsAsciiHexDigitLower);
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

/// <summary>
/// The accounts signed in on this PC and the one in use, in one sealed file. What the file said before there could be several
/// is the one in use, and is still written the same way: a Beetle from before this reads that one, and this reads what that Beetle left.
/// </summary>
public sealed class SignIns
{
    /// <summary>As many as Beetle takes on one device (server/auth.js).</summary>
    public const int Most = 10;

    private readonly object _lock = new();
    private readonly ISeal _seal;
    private readonly string _file;
    private readonly List<SignIn> _all = [];
    // Their folders' names, the one in use first and the one used before it next.
    private List<string> _used = [];

    public event Action? Changed;

    public SignIns(Places places, ISeal seal)
    {
        (_seal, _file) = (seal, Path.Combine(places.Private, "sign-in"));
        if (Places.Read(_file) is not { } kept || seal.Open(kept) is not { } plain || J.Parse(plain) is not { } j || SignIn.From(j) is not { } top) return;
        _all.AddRange(j.List("all", SignIn.From).OfType<SignIn>().Take(Most));
        // A Beetle from before there were several changed it: what it says of its account is newer than what the list says.
        var at = _all.FindIndex(top.Same);
        if (at < 0) _all.Insert(0, top); else if (_all[at].Sid != top.Sid) _all[at] = top with { Folder = _all[at].Folder, Uuid = top.Uuid ?? _all[at].Uuid };
        var mine = _all.First(top.Same).Name;
        _used = [mine, .. j.Strings("used").Where(n => n != mine && _all.Any(s => s.Name == n))];
    }

    /// <summary>In the order they came, which stays as it is while one or the other is used.</summary>
    public IReadOnlyList<SignIn> All { get { lock (_lock) return [.. _all]; } }
    /// <summary>The one in use. Null: nobody is signed in.</summary>
    public SignIn? Now { get { lock (_lock) return Newest(); } }
    private SignIn? Newest() => _used.Select(n => _all.FirstOrDefault(s => s.Name == n)).FirstOrDefault(s => s is not null) ?? _all.FirstOrDefault();

    /// <summary>One more, or a newer sign-in of one that is there, in its place. Hands back what is kept: its folders can have another name than they would by themselves.</summary>
    public SignIn Put(SignIn s, bool use = true)
    {
        lock (_lock)
        {
            var at = _all.FindIndex(s.Same);
            if (at >= 0) _all[at] = s = Named(s with { Uuid = s.Uuid ?? _all[at].Uuid }, _all[at].Name);
            // Its name was somebody else's here, whose folders are still called after it.
            else _all.Add(s = _all.Any(o => o.Name == s.Name) ? s with { Folder = Places.Hash(Guid.NewGuid().ToString())[..32] } : s);
            if (use || _used.Count == 0) First(s);
            Write();
        }
        Changed?.Invoke();
        return s;
    }

    /// <summary>Beetle said who this sign-in's account is: what its name is now, and its id for good. Its folders stay its own.</summary>
    public SignIn Called(SignIn s, string id, string? uuid)
    {
        lock (_lock)
        {
            var at = _all.FindIndex(s.Is);
            var now = Named(s with { AccountId = id, Uuid = uuid ?? s.Uuid }, s.Name);
            if (at < 0 || now == _all[at]) return s;
            s = _all[at] = now;
            Write();
        }
        Changed?.Invoke();
        return s;
    }

    private static SignIn Named(SignIn s, string folder) => s with { Folder = SignIn.NameOf(s.Base, s.AccountId) == folder ? null : folder };

    public void Use(SignIn s)
    {
        lock (_lock) { if (s.Is(Newest()) || !_all.Any(s.Is)) return; First(s); Write(); }
        Changed?.Invoke();
    }

    public void Remove(SignIn s)
    {
        lock (_lock) { if (_all.RemoveAll(s.Same) == 0) return; _used.Remove(s.Name); Write(); }
        Changed?.Invoke();
    }

    private void First(SignIn s) => _used = [s.Name, .. _used.Where(n => n != s.Name)];

    private void Write()
    {
        if (Newest() is not { } top) { try { File.Delete(_file); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } return; }
        Places.Write(_file, _seal.Seal(top.Json.With("all", J.Arr(_all.Select(a => a.Json))).With("used", J.Texts(_used)).Utf8()));
    }
}

/// <summary>One account's sign-in, as what is its own holds it. It ends for that account alone.</summary>
public sealed class SessionStore
{
    private readonly object _lock = new();
    private readonly SignIns _all;
    private SignIn? _now;

    /// <summary>Of the one in use on this PC.</summary>
    public SessionStore(Places places, ISeal seal) : this(new SignIns(places, seal)) => _now = _all.Now;
    /// <param name="all">Those of this PC.</param>
    /// <param name="one">Which of them. Null: of nobody yet.</param>
    public SessionStore(SignIns all, SignIn? one = null) => (_all, _now) = (all, one);

    public event Action? Changed;

    public SignIn? Current { get { lock (_lock) return _now; } }

    public void Save(SignIn value)
    {
        lock (_lock)
        {
            if (_now is { } was && !was.Same(value)) _all.Remove(was);
            _now = _all.Put(value, _now is null || _now.Same(_all.Now));
        }
        Changed?.Invoke();
    }

    /// <summary>As Beetle says who it is now.</summary>
    public void Called(string id, string? uuid) { lock (_lock) if (_now is { } s && id.Length > 0) _now = _all.Called(s, id, uuid); }

    public void Clear()
    {
        lock (_lock) { if (_now is { } was) _all.Remove(was); _now = null; }
        Changed?.Invoke();
    }
}

/// <summary>
/// Small things the app remembers on this PC. Nothing here is secret. Each account has a file with what is its own; what is
/// of this PC (its window, its sounds) is in one they share, and whoever asks for something needn't know in which it is.
/// </summary>
public sealed class Prefs
{
    private readonly string _file;
    private readonly object _lock = new();
    private readonly Prefs? _device;
    private J _all;

    /// <param name="places">This PC's, or an account's.</param>
    /// <param name="device">What is of this PC. There is one of it, whoever reads it: each would write over what another wrote.</param>
    public Prefs(Places places, Prefs? device = null)
    {
        _file = Path.Combine(places.Own, "settings.json");
        _device = places.Account is null ? null : device ?? new Prefs(places.Device);
        _all = Places.Read(_file) is { } b ? J.Parse(b) ?? J.Obj() : J.Obj();
        if (!_all.IsObject) _all = J.Obj();
    }

    /// <summary>Null or nothing takes it out.</summary>
    [System.Diagnostics.CodeAnalysis.AllowNull]
    public J this[string key]
    {
        get { if (_device is { } d && !OfTheAccount.Contains(key)) return d[key]; lock (_lock) return _all[key]; }
        set
        {
            if (_device is { } d && !OfTheAccount.Contains(key)) { d[key] = value; return; }
            lock (_lock) { _all = _all.With(key, value is null || value.IsNull ? null : value); Places.Write(_file, _all.Utf8(true)); }
        }
    }

    public bool On(string key, bool otherwise = false) => this[key].Flag ?? otherwise;

    /// <summary>This install's own id, sent with the PC's registration: one per install, never reused. All its accounts have the same.</summary>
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

    private static readonly HashSet<string> OfTheAccount = ["me", "home", "rail", "features", "inbox_seq", "inbox_up", "recording_consent", "call_notice", "call_notice_by", "ask_key", "desktop_widgets", "rules", "phone", "chat", "filters", "clocks", "org_making", "org_in", Today.Kept, ChatSide.Kept, Access.Kept];
    public void ClearForSignOut() { foreach (var k in OfTheAccount) if (!this[k].IsNull) this[k] = J.Null; }

    /// <summary>What was the account's own while there was only one goes over to its file. It is written there before it is taken out here.</summary>
    internal void Give(Prefs to)
    {
        var mine = OfTheAccount.Where(k => !this[k].IsNull).ToList();
        foreach (var k in mine) if (to[k].IsNull) to[k] = this[k];
        foreach (var k in mine) this[k] = J.Null;
    }
}

/// <summary>Signing in: the browser does it, and hands this app a one-time code only it can use (server/auth.js).</summary>
public sealed class SignInFlow
{
    /// <summary>The link Beetle sends the browser back to. The phone apps' own name, which Beetle already knows.</summary>
    public const string Scheme = "com.teamofsilicons.beetle";

    public string Verifier { get; } = Base64Url(RandomNumberGenerator.GetBytes(48));
    public string Challenge => Base64Url(SHA256.HashData(Encoding.ASCII.GetBytes(Verifier)));

    /// <param name="server">Which Beetle.</param>
    /// <param name="add">Silicon Accounts asks which account, also of somebody who is signed in there.</param>
    /// <param name="want">The account that is meant. Silicon Accounts can't choose it for them, so it is compared with the one that comes.</param>
    public string Address(string server, bool add = false, string? want = null) => $"{server}/auth/app?app={Scheme}&challenge={Challenge}{(add ? "&add=1" : "")}{(want is null ? "" : $"&want={want.Enc()}")}";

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
