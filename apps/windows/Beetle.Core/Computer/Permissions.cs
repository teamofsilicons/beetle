using System.Security.Cryptography;

namespace Beetle.Core.Computer;

/// <summary>How far a silicon may go with a part of this PC that it was allowed. What was denied has no level (<see cref="Permissions.Denied"/>).</summary>
public enum Level { Ask, Folders, Always }

/// <summary>What was chosen for one silicon and one part, as Beetle's server writes it. Null: nothing yet.</summary>
public static class Choices
{
    public const string Always = "always", Ask = "ask", Folders = "folders", Deny = "deny";
    public static string Of(Grant g) => g.Level switch { Level.Always => Always, Level.Folders => Folders, _ => Ask };
    public static string Words(string? choice) => choice switch { Always => "Always allow", Ask => "Ask each time", Folders => "Always in folders", Deny => "Deny", _ => "Asks the first time" };
}

public static class Parts
{
    public const string Terminal = "terminal", Files = "files", Control = "control", Screen = "screen", Clipboard = "clipboard", Automation = "automation", Apps = "apps";

    /// <summary>What can only be allowed at this PC itself, silicon by silicon.</summary>
    public static readonly string[] Here = [Terminal, Files, Control, Screen, Clipboard, Automation];

    public static string Name(string part) => part switch
    {
        Terminal => "Terminal", Files => "Files", Control => "Control apps", Screen => "Screen", Clipboard => "Clipboard", Automation => "Automation", Apps => "Installed apps",
        "notify" => "Notifications", "triggers" => "Triggers", "location" => "Location", "wifi" => "Wi-Fi", "bluetooth" => "Bluetooth", "widgets" => "Widgets", _ => part,
    };

    public static string About(string part) => part switch
    {
        Terminal => "It can run commands on this PC, as if you typed them.", Files => "It can read and change files on this PC.", Control => "It can see other apps and use them for you.",
        Screen => "It can take a picture of everything on your screen.", Clipboard => "It can see what you copied last, and copy something for you.", Automation => "It can run PowerShell scripts that reach into other apps.",
        Apps => "It can see which apps you have, not what’s in them.", "notify" => "It can notify you and ask you things.", "triggers" => "It can remind you, or be told, at a time or when something changes here.",
        "wifi" => "It can see which Wi-Fi this PC is on.", "widgets" => "It can put widgets on your desktop.", "location" => "It can see where this PC is.", _ => "",
    };

    public static bool HasFolders(string part) => part is Terminal or Files;
    /// <summary>To ask is a notification itself.</summary>
    public static bool Asks(string part) => part != "notify";
    /// <summary>What picked folders mean, wherever that level is offered or shown. A command runs by itself and Windows
    /// holds only its writing; a file is fetched by Beetle, which asks about any other.</summary>
    public static string InFolders(string part) => part == Files ? "It reads and changes files in these. For any other it asks you." : "It can change files only in these. It can still read others.";
    /// <summary>How far a part goes where nobody said how far: what can do harm asks each time.</summary>
    public static Level First(string part) => part is Terminal or Files or Automation ? Level.Ask : Level.Always;
}

public sealed record Grant(Level Level, List<string> Folders)
{
    public J Json => J.Obj(("level", Level.ToString().ToLowerInvariant()), ("folders", J.Texts(Folders)));
    public static Grant? From(J j) => j.S("level") switch
    {
        "ask" => new(Level.Ask, []), "always" => new(Level.Always, []),
        "folders" when j.Strings("folders") is { Count: > 0 } f => new(Level.Folders, f),
        "folders" => new(Level.Ask, []),
        _ => null,
    };
    public bool Equals(Grant? o) => o is not null && Level == o.Level && Folders.SequenceEqual(o.Folders);
    public override int GetHashCode() => HashCode.Combine(Level, Folders.Count);
}

/// <summary>
/// Who may do what on this PC, as chosen on this PC. This file, not the server's word, is what every job
/// is checked against. It is sealed for this Windows account and signed; one that was changed any other
/// way is thrown away, and then nothing is allowed. It is held open while Beetle runs. A "deny" is kept
/// beside what was allowed; a Beetle from before it reads that as not allowed.
/// </summary>
/// <remarks>Each account signed in on this PC has its own part of it: what is allowed in one is never allowed in another, also when it is the same silicon. Only the main switch is one for all.</remarks>
public sealed class Permissions : IDisposable
{
    private readonly Book _book;
    private readonly string? _account;
    private readonly object _lock;

    /// <summary>Something changed in this account's part, or the main switch did.</summary>
    public event Action? Changed;
    /// <summary>The file was there and was not one Beetle wrote: all that was chosen is gone, and the page says so.</summary>
    public bool WasTampered => _book.Tampered;

    public Permissions(Places places, ISeal seal) : this(new Book(Path.Combine(places.Private, "permissions"), seal), null) { }
    private Permissions(Book book, string? account)
    {
        (_book, _account, _lock) = (book, account, book.Lock);
        book.Changed += who => { if (who is null || who == (_account ?? "")) Changed?.Invoke(); };
    }

    /// <summary>One account's part, by what its folders are called.</summary>
    public Permissions Of(string account)
    {
        // Where it can't be written down, nothing is allowed either.
        if (!_book.All["accounts"].Has(account)) try { _book.Change(account, a => a.With("accounts", a["accounts"].With(account, J.Obj()))); } catch (IOException) { }
        return new(_book, account);
    }

    /// <summary>What was chosen while there was only one account is that one's.</summary>
    public void Give(string account)
    {
        string[] what = ["silicons", "phone_asks", "passed"];
        var had = J.Obj(what.Select(k => KeyValuePair.Create(k, _book.All[k])).Where(x => !x.Value.IsNull));
        if (had.Fields.Count == 0) return;
        if (WasTampered) return;
        _book.Change(account, a => what.Aggregate(a, (x, k) => x.With(k, null)).With("accounts", a["accounts"].With(account, had.Merge(a["accounts"][account].IsObject ? a["accounts"][account] : J.Obj()))));
    }

    /// <summary>The file itself, held open for all of them.</summary>
    private sealed class Book : IDisposable
    {
        private readonly ISeal _seal;
        private readonly FileStream? _held;
        public readonly object Lock = new();
        public J All { get; private set; } = J.Obj();
        public bool Tampered { get; }
        /// <summary>Whose part it was. "": of the only account there is. Null: everybody's.</summary>
        public event Action<string?>? Changed;

        public Book(string file, ISeal seal)
        {
            _seal = seal;
            try
            {
                _held = new FileStream(file, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
                if (_held.Length == 0) return;
                var kept = new byte[Math.Min(_held.Length, 4 << 20)];
                _held.ReadExactly(kept);
                if (_seal.Open(kept) is { Length: > 32 } plain && CryptographicOperations.FixedTimeEquals(SHA256.HashData(plain.AsSpan(32)), plain.AsSpan(0, 32)) && J.Parse(plain.AsSpan(32)) is { IsObject: true } j) All = j;
                else Tampered = true;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Tampered = true; }
        }

        public void Change(string? who, Func<J, J> how)
        {
            lock (Lock)
            {
                All = how(All);
                var json = All.Utf8();
                var sealed_ = _seal.Seal([.. SHA256.HashData(json), .. json]);
                if (_held is null) throw new IOException("Who may do what on this PC could not be kept.");
                _held.Position = 0;
                _held.Write(sealed_);
                _held.SetLength(sealed_.Length);
                _held.Flush(true);
            }
            Changed?.Invoke(who);
        }

        public void Dispose() => _held?.Dispose();
    }

    // This account's part of it.
    private J _all => _account is null ? _book.All : _book.All["accounts"][_account];
    private void Change(Func<J, J> how) => _book.Change(_account ?? "", a => _account is null ? how(a) : a.With("accounts", a["accounts"].With(_account, how(a["accounts"][_account] is { IsObject: true } mine ? mine : J.Obj()))));

    /// <summary>The main switch: off, no silicon does anything on this PC, whatever else is chosen and whichever account it is of.</summary>
    public bool Off
    {
        get => _book.All.B("off");
        // Each account's Beetle has to hear that it is on again, or its "off" would turn it off once more.
        set => _book.Change(null, a =>
        {
            J Owes(J of) => of.With("owes_on", value || !a.B("off") ? null : true);
            a = a.With("accounts", a["accounts"].IsObject ? J.Obj(a["accounts"].Fields.Select(x => KeyValuePair.Create(x.Key, Owes(x.Value)))) : null);
            return (_account is null ? Owes(a) : a).With("off", value);
        });
    }
    /// <summary>It was turned on here, and this account's Beetle hasn't taken that yet.</summary>
    internal bool OwesOn { get => _all.B("owes_on"); set { if (value != OwesOn) Change(a => a.With("owes_on", value ? true : null)); } }

    /// <summary>What waits for a tap may also be answered on the carbon's own signed-in phone.</summary>
    public bool PhoneAsks { get => _all.B("phone_asks"); set => Change(a => a.With("phone_asks", value)); }
    /// <summary>Names of environment variables that look secret and are handed to commands anyway.</summary>
    public List<string> Passed { get => _all.Strings("passed"); set => Change(a => a.With("passed", J.Texts(value.Select(v => v.Trim()).Where(v => v.Length > 0).Distinct()))); }

    private static string KeyOf(Who s) => s.Uuid.OrNull() ?? s.Id;

    /// <summary>What was allowed, or null when it was denied or nothing was chosen. A silicon made again under the same id is another one: its uuid differs.</summary>
    public Grant? For(Who silicon, string part)
    {
        lock (_lock)
        {
            var s = _all["silicons"][KeyOf(silicon)];
            return Off || s.S("id") != silicon.Id ? null : Grant.From(s["parts"][part]);
        }
    }

    /// <summary>The same, whatever the main switch says: what the page shows.</summary>
    public Grant? Chosen(Who silicon, string part) { lock (_lock) return Grant.From(_all["silicons"][KeyOf(silicon)]["parts"][part]); }

    /// <summary>Denied on this PC. Only this PC takes that back.</summary>
    public bool Denied(Who silicon, string part) { lock (_lock) return Denies(_all["silicons"][KeyOf(silicon)]["parts"][part]); }
    private static bool Denies(J part) => part.S("level") == Choices.Deny;
    private static J OnlyDenied(J parts) => J.Obj(parts.Fields.Where(p => Denies(p.Value)));

    /// <summary>All that was allowed.</summary>
    public List<(Who Silicon, Dictionary<string, Grant> Parts)> All()
    {
        lock (_lock)
            return _all["silicons"].Fields.Select(f => (new Who(f.Value["who"]), f.Value["parts"].Fields.Select(p => (p.Key, Grant.From(p.Value))).Where(p => p.Item2 is not null).ToDictionary(p => p.Key, p => p.Item2!)))
                .Where(x => x.Item2.Count > 0).ToList();
    }

    public bool Any => All().Count > 0;

    /// <summary>Only ever called from Beetle's own window, by a person's press there.</summary>
    public void Allow(Who silicon, string part, Grant grant) => Put(silicon, part, grant.Json);
    public void Deny(Who silicon, string part) => Put(silicon, part, J.Obj(("level", Choices.Deny)));

    private void Put(Who silicon, string part, J what) => Change(a =>
    {
        var key = KeyOf(silicon);
        var s = a["silicons"][key];
        if (s.S("id") != silicon.Id) s = J.Obj(("parts", OnlyDenied(s["parts"])));
        s = J.Obj(("id", silicon.Id), ("who", silicon.Json), ("parts", s["parts"].With(part, what)));
        return a.With("silicons", a["silicons"].With(key, s));
    });

    /// <summary>As if nothing had been chosen: it asks the first time.</summary>
    public void Take(Who silicon, string part) => Change(a =>
    {
        var key = KeyOf(silicon);
        return a["silicons"][key].IsObject ? a.With("silicons", a["silicons"].With(key, a["silicons"][key].With("parts", a["silicons"][key]["parts"].With(part, null)))) : a;
    });

    /// <summary>All that was allowed goes. What was denied stays so.</summary>
    public void TakeAll() => Change(a => a.With("silicons", J.Obj(a["silicons"].Fields.Select(s => KeyValuePair.Create(s.Key, s.Value.With("parts", OnlyDenied(s.Value["parts"])))).Where(s => s.Value["parts"].Fields.Count > 0))));
    /// <summary>Signed out: nothing is allowed in this account any more.</summary>
    public void Forget() { if (_account is null) Change(a => a.With("silicons", null)); else _book.Change(_account, a => a.With("accounts", a["accounts"].With(_account, null))); }

    /// <summary>Lets go of the file, which is held for every account at once.</summary>
    public void Dispose() => _book.Dispose();
}
