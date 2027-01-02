namespace Beetle.Core;

/// <summary>What only the computer can say of the carbon in front of it.</summary>
public interface IDesk
{
    /// <summary>Seconds since a hand last moved the mouse or pressed a key, wherever on this computer. What a silicon clicks or types is no hand.</summary>
    double Idle { get; }
    /// <summary>Surely nobody: it is locked, asleep, its screen is off, or someone else uses it.</summary>
    bool Away { get; }
    /// <summary>Beetle may show a notification here now: Windows lets it, and nothing fills the whole screen.</summary>
    bool Speaks { get; }
    /// <summary>Whether Windows lets Beetle show notifications at all. Null: it isn't known.</summary>
    bool? Notices => null;
}

/// <summary>Where nobody can say: somebody is taken to be there.</summary>
public sealed class AnyDesk : IDesk { public double Idle => 0; public bool Away => false; public bool Speaks => true; }

/// <summary>How a notification goes up. <paramref name="Popup"/>: it comes up over the screen; without, it is in Windows' list only.</summary>
public readonly record struct Loud(bool Popup, bool Sound);

/// <summary>
/// One place tells the carbon of what is new: the one they used last. Beetle picks it (server/attention.js); this says
/// whether they are here, hears how loud to be, and decides what there is to tell of.
/// </summary>
public sealed class Attention(Hub hub, Func<DateTimeOffset>? clock = null)
{
    /// <summary>Said again this often while they are here. Beetle forgets it after 75 seconds.</summary>
    public static readonly TimeSpan Beat = TimeSpan.FromSeconds(30);
    /// <summary>Without input for this long nobody is taken to be here.</summary>
    public const double Near = 600;
    /// <summary>Input after this long without any is said at once: this is the place to tell them from the first touch.</summary>
    private const double Pause = 10;
    private static readonly TimeSpan Together = TimeSpan.FromSeconds(3);

    private readonly Func<DateTimeOffset> _now = clock ?? (() => DateTimeOffset.UtcNow);
    private (bool Here, bool Speaks, bool Front, bool Rings)? _told;
    private DateTimeOffset _at;
    private readonly Sounded _sounded = hub.Accounts?.Sounded ?? new();
    private double _idle;
    private bool _failed, _older, _again, _away, _left;
    private Task _saying = Task.CompletedTask;
    private CancellationTokenSource? _on;

    /// <summary>As Beetle last said it: aloud, quiet, or not (which only pages hear, and is quiet here). Aloud until it says.</summary>
    public string How { get; private set; } = "aloud";
    /// <summary>Whether a call for this account is heard: not while it is muted or in its quiet hours, unless they let calls through. Beetle says it.</summary>
    public bool MayRing { get; private set; } = true;
    /// <summary>This Beetle says of each message whether it was seen. An older one leaves that to the app.</summary>
    public bool Knows { get; private set; }
    /// <summary>Beetle is in front, and the screen can be looked at.</summary>
    public bool InFront => hub is { Foreground: true, Covered: false } && !hub.Desk.Away;

    /// <summary>A message to tell of: its chat, what it is, and how loud.</summary>
    public event Action<string, Entry, Loud>? Tell;
    /// <summary>One for the chat open in front of them, which nobody has touched for a while: a soft sound says that it is there.</summary>
    public event Action? Ping;
    /// <summary>A chat was read, here or anywhere: what was said of it goes.</summary>
    public event Action<string>? Read;
    /// <summary>The whole list was read: only these chats have anything unread.</summary>
    public event Action<IReadOnlyCollection<string>>? Sweep;

    // ---------- who is here ----------

    private bool Here => !hub.Desk.Away && hub.Desk.Idle <= Near;
    private bool Speaks => hub.Prefs.On("notify", true) && hub.Desk.Speaks;
    // A page beside Beetle on this PC stays quiet when a call comes, as long as this rings.
    private bool Rings => hub.Prefs.On("ring_here", true);

    public void Start()
    {
        if (_on is not null) return;
        _left = false;
        var on = _on = new CancellationTokenSource();
        _ = Go();
        async Task Go() { try { while (true) { await Task.Delay(1000, on.Token); Look(); } } catch (OperationCanceledException) { } }
    }

    /// <summary>One look at the desk, every second: what changed is said at once, and that they are here every half minute.</summary>
    public void Look()
    {
        var (idle, was) = (hub.Desk.Idle, _idle);
        _idle = idle;
        var gone = hub.Desk.Away;
        // The chat on screen is nobody's while the screen is locked or off, and theirs again when they are back.
        if (_left) return;
        if (gone != _away) { _away = gone; _ = Moved(); return; }
        if (!hub.Repo.Connected || _older) return;
        var now = (Here, Speaks, hub.Foreground, Rings);
        var due = _now() - _at >= Beat;
        if (now != _told || due && (Here || _failed) || Here && was >= Pause && idle < was) _ = Say();
    }

    private async Task Moved() { await Say(); await hub.Repo.Refocus(); }

    /// <summary>The feed opened, or opened again: it knows nothing of this computer yet.</summary>
    internal Task Opened() { (_told, _older, _failed) = (null, false, false); return Say(); }

    /// <summary>Says how it is now. One word at a time, so that the last one that arrives is the last that was true.</summary>
    public Task Say()
    {
        if (!hub.Repo.Connected || _older || _left) return Task.CompletedTask;
        if (!_saying.IsCompleted) { _again = true; return _saying; }
        return _saying = Go();
        async Task Go() { do { _again = false; await One(Here); } while (_again && !_older && !_left); }
    }

    /// <summary>Beetle is closed: a page of it that is in front of them speaks from now on.</summary>
    public async Task Leave()
    {
        _on?.Cancel();
        _left = true;
        // After a word that is still on its way: this one is the last.
        await Task.WhenAny(_saying, Task.Delay(500));
        if (hub.Repo.Connected && !_older) await One(false);
    }

    private async Task One(bool here)
    {
        var (speaks, front, rings) = (Speaks, hub.Foreground, Rings);
        (_told, _at) = ((here, speaks, front, rings), _now());
        try
        {
            var r = await hub.Api.Request("POST", $"/api/feed/{hub.Repo.Tab}/here",
                J.Obj(("here", here), ("idle", (int)Math.Clamp(hub.Desk.Idle, 0, 1e6)), ("speaks", speaks), ("front", front && !hub.Desk.Away), ("items", true), ("rings", rings), ("notices", hub.Desk.Notices is { } n ? n && hub.Prefs.On("notify", true) ? "on" : "off" : null)), default, 10);
            _failed = false;
            if (r.So("how") is { } how) How = how;
        }
        // One from before there was this has nothing to say to it. Anything else is said again at the next beat.
        catch (ApiError e) { if (e.Status == 404) _older = true; else _failed = true; }
    }

    // ---------- what there is to tell of ----------

    /// <summary>How loud one more is now. Several within three seconds make one sound.</summary>
    /// <param name="here">It waits for a press on this very computer: said aloud wherever they are.</param>
    public Loud Now(bool here = false)
    {
        if (How != "aloud" && !here) return new(false, false);
        if (_now() - _sounded.At < Together) return new(true, false);
        _sounded.At = _now();
        return new(true, true);
    }

    /// <summary>One event of the feed, after the list took it.</summary>
    internal void Heard(J ev)
    {
        switch (ev.Type)
        {
            case "hello": _counts = ev["dm"].IsNull || ev.B("dm"); break;
            case "attention": (Knows, How, MayRing) = (true, ev.So("how") ?? "aloud", ev["rings"].Flag != false); break;
            case "message" when ev.So("key") is { } key && ev["entry"].IsObject && !ev.B("request"): Message(key, new Entry(ev["entry"]), ev.B("seen") || ev["chat"].B("muted")); break;
            case "rail" when ev["item"].IsObject && !ev.B("stale"): if (_counts && ev["item"].I("unread") == 0) Read?.Invoke(ev["item"].S("key")); break;
            case "rail.gone" when ev.So("key") is { } gone: Read?.Invoke(gone); break;
        }
    }

    // When the newest message of a chat came that they were told of, or that was seen: never twice.
    private readonly Dictionary<string, string> _last = [];
    private void Note(string key, string? at) { if (at is not null && string.CompareOrdinal(at, _last.GetValueOrDefault(key) ?? "") > 0) _last[key] = at; }

    private async void Message(string key, Entry e, bool seen)
    {
        Note(key, e.At);
        if (seen || !hub.Prefs.On("notify", true) || hub.Repo.Quiet.Muted) return;
        // Not in the list: a new chat, whose item follows, or a stranger's that waits in Requests and says nothing.
        bool Asks() => key.StartsWith("c:", StringComparison.Ordinal) && hub.Repo.RequestOf(key[2..]) is not null;
        for (var n = 0; n < 40 && hub.Repo.Item(key) is null && !Asks(); n++) await Task.Delay(250);
        if (hub.Repo.Item(key) is not { } item || !Worth(e, item, hub.Repo.Muted(key))) return;
        // Open in front of them. Beetle said that they see it, or it is nobody's yet and stays unread.
        if (hub.Repo.Quiet.Muted) return;
        if (OnScreen(key)) { if (Knows && hub.Prefs.On("notify_sound", true) && Now() is { Sound: true }) Ping?.Invoke(); return; }
        Tell?.Invoke(key, e, Now());
    }

    /// <summary>A chat that is muted, or not theirs yet, says nothing.</summary>
    internal static bool Worth(Entry e, RailItem? item, bool muted) => e.Bubbly && !e.Mine && !e.Changed && !muted && item is not { Request: true } and not { Blocked: true };

    public bool OnScreen(string key) => InFront && hub.Repo.Focused == key;

    /// <summary>Looked at once more right before it goes up: it may have been read meanwhile, here or on their phone.</summary>
    public bool Still(string key) => !OnScreen(key) && !(_counts && hub.Repo.Items.FirstOrDefault(i => i.Key == key) is { Unread: 0 });

    // Whether somebody counts what is unread: without Silicon DM nobody does, and 0 says nothing.
    private bool _counts = true;

    // ---------- the list, read whole ----------

    private Dictionary<string, string>? _knew;
    private bool _met;

    /// <summary>The line is gone, or the PC goes to sleep: what is new when it is back was missed.</summary>
    public void Dropped() { if (_met) _knew ??= hub.Repo.Items.ToDictionary(i => i.Key, i => i.Last?.At ?? ""); }

    /// <summary>Beetle's own answer, not one from before. After a break they are told once of what came in it.</summary>
    internal void Listed(Rail list)
    {
        _counts = list.Dm;
        if (_counts) Sweep?.Invoke(list.Items.Concat(list.Hidden).Where(i => i.Unread > 0).Select(i => i.Key).ToHashSet());
        if (!hub.Repo.Live) return;
        _met = true;
        if (_knew is not { } knew) return;
        _knew = null;
        _ = Missed(knew);
    }

    // Once Beetle has heard that they are here, and said how loud to be.
    private async Task Missed(Dictionary<string, string> knew)
    {
        await _saying;
        if (!hub.Prefs.On("notify", true) || hub.Repo.Quiet.Muted) return;
        foreach (var i in hub.Repo.Items.Where(i => i is { Unread: > 0, Muted: false, Request: false, Last.Mine: false } && !OnScreen(i.Key)).OrderBy(i => i.Last!.At, StringComparer.Ordinal).ToList())
        {
            var at = i.Last!.At ?? "";
            if (string.CompareOrdinal(at, knew.GetValueOrDefault(i.Key) ?? "") <= 0 || string.CompareOrdinal(at, _last.GetValueOrDefault(i.Key) ?? "") <= 0) continue;
            Note(i.Key, at);
            Tell?.Invoke(i.Key, new Entry { Id = "", Role = i.IsSilicon ? "silicon" : "other", Text = i.Last.Text, At = at, From = i.Last.From }, Now());
        }
    }

    /// <summary>Another account is in use: who is here is said with that one's feed, and is true for this one too.</summary>
    internal void Rest() { _on?.Cancel(); (_on, _told) = (null, null); }

    internal void Forget() { _on?.Cancel(); _on = null; (_told, _knew, _met, Knows, How) = (null, null, false, false, "aloud"); _last.Clear(); }
}
