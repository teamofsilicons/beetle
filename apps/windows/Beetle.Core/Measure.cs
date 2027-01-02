using System.Diagnostics;
using System.Globalization;

namespace Beetle.Core;

/// <summary>What a card says: the words of Beetle's server, and no others (docs/analytics.md, "What each app needs").</summary>
public sealed record MeasureCard(string Title, string Text, string Yes, string No, string More, string Link, string SpokenYes, string SpokenNo, string SpokenMore, string SaidYes, string SaidNo)
{
    public MeasureCard(J j) : this(j.S("title"), j.S("text"), j.S("yes"), j.S("no"), j["more"].S("text"), j["more"].S("link"), j["spoken"].Said("yes") ?? j.S("yes"), j["spoken"].Said("no") ?? j.S("no"), j["spoken"].Said("more") ?? j["more"].S("text"), j["said"].S("yes"), j["said"].S("no")) { }
}

/// <summary>
/// Whether Beetle may count how this account uses it, the card that asks, and what this window tells. The server decides all
/// of it: whether a card is shown, which one, its words, and whether anything may be told. Until it may, nothing is kept and
/// nothing is sent, and nothing is ever written to this PC. Names alone go out, those of server/measure-names.json: never a
/// title, a word, an id, a file or an error's message. (The web's is web/measure.js.)
/// </summary>
public sealed class Measure(Hub hub, Func<DateTimeOffset>? clock = null)
{
    /// <summary>Records in one sending.</summary>
    public const int Most = 200;
    /// <summary>Seconds between two sendings.</summary>
    public const int Every = 60;
    /// <summary>Seconds the card that tells is in front of them before it counts as shown.</summary>
    public const int Looked = 4;
    private const int Errors = 5;
    private const string At = "/api/measure";
    private static readonly TimeSpan Back_ = TimeSpan.FromMinutes(30);

    private readonly Func<DateTimeOffset> _now = clock ?? (() => DateTimeOffset.UtcNow);
    private readonly List<J> _early = [];
    private List<(J Record, bool Tried)> _did = [];
    private string? _screen, _step;
    private string _session = Guid.NewGuid().ToString();
    private int _front, _clock, _seen, _errors;
    private bool _telling;
    private DateTimeOffset _asked = DateTimeOffset.MinValue;
    private DateTimeOffset? _away;
    private int _turn;

    /// <summary>How it stands, or null until Beetle said so.</summary>
    public J? State { get; private set; }
    /// <summary>"ask", "tell" or null: no card now.</summary>
    public string? Card => State?.Said("card");
    public MeasureCard? Words => Card is null ? null : new(State!["text"]["card"]);
    public bool Counting => State?.B("counting") == true;
    /// <summary>How the switch in Settings stands.</summary>
    public bool On => State?.B("on") == true;
    /// <summary>Why there is no switch: "not_here", "age", "organization". Null: there is one.</summary>
    public string? Settled => State?.Said("settled");
    /// <summary>Whether Settings → Privacy has the rows of it.</summary>
    public bool Rows => State is not null && Settled is not ("not_here" or "age");
    /// <summary>The words of those rows.</summary>
    public J Row => State?["text"]["settings"] ?? J.Null;
    public event Action? Changed;

    /// <summary>What goes with every sending, as far as it is known: the version of Windows, how wide the window is, the connection.</summary>
    public Func<(string? Version, double Wide, string? Connection)> Device { get; set; } = () => (null, 0, null);
    public static string Zone { get; set; } = "";

    private string Zoned => $"{At}?zone={Zone.Enc()}";
    private bool Waits => State is null || Card is not null || Settled is null && !On;

    // ---------- asking ----------

    private bool _active;
    /// <summary>This account is the one in use. What happens for another is nobody's to count here.</summary>
    public void Begin() { if (_active) return; _active = true; _ = Ask(); }

    /// <summary>How it stands. When Beetle can't be reached nothing is said about it, and nobody is held up.</summary>
    public async Task Ask()
    {
        if (!hub.Repo.SignedIn || hub.Repo.Blocked is not null) return;
        _asked = _now();
        var mine = _turn;
        try { var j = await hub.Api.Get(Zoned); if (mine == _turn) Took(j); } catch (ApiError) { }
    }

    /// <summary>The window came to the front: a card may have its time now, or was answered on another device.</summary>
    public void Front()
    {
        if (_away is { } since && _now() - since >= Back_) { _session = Guid.NewGuid().ToString(); _errors = 0; }
        _away = null;
        if (Waits && _now() - _asked > TimeSpan.FromSeconds(Every)) _ = Ask();
    }
    /// <summary>It went to the back: what there is goes out.</summary>
    public void Back() { _away ??= _now(); _ = Send(); }

    private async Task Put(J body)
    {
        var mine = _turn;
        var j = await hub.Api.Put(At, body.With("zone", Zone));
        if (mine == _turn) Took(j);
    }

    /// <summary>They pressed one of the two, on the card or in Settings. What can't be sent throws, with words to show. Answers what is said then, or null.</summary>
    public async Task<string?> Answer(bool yes)
    {
        var words = Words;
        await Put(J.Obj(("answer", yes ? "yes" : "no"), ("words", State?.Io("words") ?? 1)));
        // A yes to words that have changed meanwhile is none: the new card is up instead.
        return yes && !On ? null : yes ? words?.SaidYes : words?.SaidNo;
    }

    /// <summary>What was counted about them goes.</summary>
    public async Task Remove() { var mine = _turn; var j = await hub.Api.Delete(Zoned); if (mine == _turn) Took(j); }
    /// <summary>All of it, as a file ("what-beetle-counted.json").</summary>
    public Task<byte[]> Copy() => hub.Api.Bytes($"{At}/copy");

    private void Took(J next)
    {
        if (!next.IsObject) return;
        var (was, had) = (State, Counting);
        State = next;
        // From now on. What they did before isn't told, only where they are.
        if (Counting && !had)
        {
            _did = [.. (was is null ? _early : new[] { _screen is null ? null : J.Obj(("screen", _screen)), _step is null ? null : J.Obj(("step", _step)) }.OfType<J>()).Select(r => (r, false))];
            _front = 0;
        }
        if (!Counting) _did = [];
        _early.Clear();
        if (was is null || was.ToString() != next.ToString()) Changed?.Invoke();
    }

    // ---------- telling ----------

    /// <summary>Once a second while the window is in front.</summary>
    /// <param name="card">The card is really before their eyes: on screen, under nothing, and no call is on.</param>
    public void Tick(bool card)
    {
        _front++;
        if (Card == "tell" && !Counting && !_telling && card && ++_seen >= Looked) _ = Shown();
        if (++_clock < Every) return;
        _clock = 0;
        _ = Send();
    }
    private async Task Shown()
    {
        _telling = true;
        try { await Put(J.Obj(("shown", State!.Io("words") ?? 1))); } catch (ApiError) { _seen = 0; } finally { _telling = false; }
    }

    private J About()
    {
        var (version, wide, connection) = Device();
        return J.Obj(("device", "computer"), ("system", "windows"), ("system_version", version), ("language", CultureInfo.CurrentUICulture.Name.OrNull()), ("zone", Zone.OrNull()),
            ("window", wide <= 0 ? null : wide < 600 ? "compact" : wide < 1024 ? "medium" : "wide"), ("connection", connection), ("look", "light"));
    }

    public async Task Send()
    {
        if (!Counting || _did.Count == 0 && _front < 5) return;
        var (now, front, mine) = (_did, _front, _turn);
        (_did, _front) = ([], 0);
        try
        {
            var j = await hub.Api.Request("POST", At, J.Obj(("session", _session), ("front", front), ("about", About()), ("did", J.Arr(now.Select(r => r.Record)))), default, 10);
            if (mine != _turn || j.B("counting")) return;
            State = State?.With("counting", false);
            _did = [];
            await Ask();
        }
        // What couldn't be sent goes along one more time.
        catch (ApiError) { if (mine == _turn && Counting) _did = [.. now.Where(r => !r.Tried).Select(r => (r.Record, true)).Concat(_did).Take(Most)]; }
    }

    private void Tell(params (string, J?)[] record)
    {
        if (!_active) return;
        var r = J.Obj(record);
        if (State is null) { if (_early.Count < Most) _early.Add(r); }
        else if (Counting && _did.Count < Most) _did.Add((r, false));
    }

    public void Screen(string? name) { if (name is null || name == _screen) return; _screen = name; Tell(("screen", name)); }
    public void Step(string name) { if (name == _step) return; _step = name; Tell(("step", name)); }
    public void Control(string name) => Tell(("control", name));
    /// <param name="name">A name of ours.</param>
    /// <param name="result">done, cancelled, failed.</param>
    /// <param name="size">Bytes, or how many.</param>
    public void Feature(string name, string result = "done", long? ms = null, long? size = null) => Tell(("feature", name), ("result", result), ("ms", ms), ("size", size));
    /// <param name="name">A name of ours.</param>
    /// <param name="value">One of our own choices, never what somebody typed.</param>
    public void Setting(string name, string value) => Tell(("setting", name), ("value", value));
    public void Time(string name, TimeSpan took) => Tell(("time", name), ("ms", (long)took.TotalMilliseconds));
    /// <summary>Call what it gives when it is done. Another account meanwhile: then it is nobody's.</summary>
    public Action Clock(string name) { var (from, mine) = (Stopwatch.StartNew(), _turn); return () => { if (mine == _turn) Time(name, from.Elapsed); }; }
    public void Notification(string name, bool opened) => Tell(("notification", name), ("was", opened ? "opened" : "shown"));
    public void Call(bool video, TimeSpan took, string ended, int people, string? why = null) => Tell(("call", video ? "video" : "audio"), ("ms", (long)took.TotalMilliseconds), ("quality", "unknown"), ("ended", ended), ("people", people), ("why", why));
    /// <param name="what">error or crash.</param>
    /// <param name="place">start, when it ended while starting; running otherwise. Nothing else is said of it.</param>
    public void Broke(string what, string place) { if (_errors++ < Errors) Tell(("broke", what), ("place", place)); }

    /// <summary>Another account is in front, or this one goes: what was collected goes out, and nothing of it stays.</summary>
    public Task Leave()
    {
        var last = Send();
        _active = false;
        _turn++;
        (State, _screen, _step, _did) = (null, null, null, []);
        _early.Clear();
        (_front, _clock, _seen, _errors, _telling, _asked, _away) = (0, 0, 0, 0, false, DateTimeOffset.MinValue, null);
        _session = Guid.NewGuid().ToString();
        return last;
    }
}

/// <summary>A mark on this PC that Beetle is open. One that is still there at the next start was left by a Beetle that didn't end well.</summary>
public sealed class OpenMark(string file)
{
    /// <summary>Where the last one ended that broke: "start" or "running". Null: it ended well.</summary>
    public string? Left { get; private set; }

    public void Starts()
    {
        try { if (File.Exists(file)) Left = File.ReadAllText(file) == "running" ? "running" : "start"; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        Put("start");
    }
    public void Runs() => Put("running");
    public void Ends() { try { File.Delete(file); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }
    private void Put(string word) { try { File.WriteAllText(file, word); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }
}
