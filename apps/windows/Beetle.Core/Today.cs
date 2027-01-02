using System.Globalization;
using System.Text.RegularExpressions;

namespace Beetle.Core;

/// <summary>A picture of the server's. Its address never shows another one.</summary>
public sealed record DayPicture(string Url, double Width, double Height)
{
    internal static DayPicture? Of(J j) => j.Said("png") is { } url && j.D("width") is > 0 and < 4000 and var w && j.D("height") is > 0 and < 4000 and var h ? new(url, w, h) : null;
}
/// <summary>What a press on the picture shows in its place: the candles are out.</summary>
public sealed record Pressed(DayPicture Picture, string Alt, string Label);
/// <summary>The one picture with its greeting.</summary>
public sealed record Greeting(string Id, string Title, DayPicture Picture, string Alt, Pressed? Press);
/// <summary>What moves for a moment, the first time on a day. No move we know: only the words.</summary>
public sealed record Flourish(string Words, string? Moves, IReadOnlyList<string> Shapes, IReadOnlyList<uint> Colours);
/// <summary>What the list wears.</summary>
public sealed record Festive(DayPicture? Garland, DayPicture? Charm, string Title, Flourish? Opening);

/// <summary>
/// What Beetle wears on a day that is celebrated (docs/celebrations.md). The server decides all of it, and no festival, country
/// or date is known here. It is asked only while somebody looks at Beetle, since the day it is first asked counts as seen. The
/// last answer is kept with its day, so that the next start has it at once. Nothing of it is logged or counted. (The web's is
/// web/celebrate.js.)
/// </summary>
public sealed partial class Today(Hub hub, Func<DateTimeOffset>? clock = null)
{
    public const string Kept = "today";
    /// <summary>How long the first page waits for the first answer.</summary>
    public static readonly TimeSpan Patience = TimeSpan.FromMilliseconds(700);
    private static readonly TimeSpan Fresh = TimeSpan.FromMinutes(10), Later = TimeSpan.FromMinutes(1), None = TimeSpan.FromHours(1);
    private static readonly string[] Kinds = ["celebration", "birthday"], Ways = ["fall", "rise", "burst"], Forms = ["paper", "streamer", "dot", "spark", "glow", "petal", "leaf", "flake", "heart"];

    /// <summary>Brings a picture, ready to be drawn. Null: it can't be had, and is left out.</summary>
    public static Func<Hub, string, Task<object?>> Bring { get; set; } = (_, url) => Task.FromResult<object?>(url);

    private readonly Func<DateTimeOffset> _now = clock ?? (() => DateTimeOffset.Now);
    private Dictionary<string, object> _art = [];
    private J _is = J.Null;
    private string? _on;
    private bool _read, _looks, _wanted;
    private DateTimeOffset? _asked, _again, _after;
    private int _turn, _told;

    public Festive? Look { get; private set; }
    public Greeting? Place { get; private set; }
    /// <summary>It is known what this day is like, and its pictures are here.</summary>
    public bool Known { get; private set; }
    public bool Asking { get; private set; }
    /// <summary>When it was first asked.</summary>
    internal DateTimeOffset? First { get; private set; }
    internal DateTimeOffset Now => _now();
    public event Action? Changed;

    public object? Art(DayPicture? d) => d is null ? null : _art.GetValueOrDefault(d.Url);
    private string Day => _now().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    private static string At(string path) => $"{path}?zone={Creating.IanaZone().Enc()}";

    /// <summary>Said again and again: whether somebody looks at Beetle now, as this account.</summary>
    public void Looks(bool now)
    {
        if (!now || !hub.Repo.SignedIn || hub.Repo.Blocked is not null) { _looks = false; return; }
        var (came, day, at) = (!_looks, Day, _now());
        _looks = true;
        if (!_read)
        {
            _read = true;
            if (hub.Prefs[Kept] is var k && k.S("on") == day && k["now"].IsObject) _ = Took(k["now"], day, ++_told, false);
        }
        if (Asking || at < _after) return;
        if (_asked is null || _wanted || _on != day || at >= _again || came && at - _asked > Fresh) _ = Ask(day);
    }
    /// <summary>Something changed: closed on another device, chosen in Settings, or switched off for everybody.</summary>
    public void Heard() { _wanted = true; _after = null; if (_looks) Looks(true); }

    private async Task Ask(string day)
    {
        var (mine, told) = (_turn, ++_told);
        (Asking, _wanted, _asked) = (true, false, _now());
        First ??= _asked;
        try
        {
            var j = await hub.Api.Request("GET", At("/api/today"), null, default, 20);
            if (mine == _turn) { _again = Until(j); await Took(j, day, told); }
        }
        catch (ApiError e)
        {
            if (mine != _turn) return;
            _after = _now() + (e.Soft ? Later : None);
            // Yesterday's goes, and of today nothing is known: as always.
            if (Known && _on != day) Put(J.Obj(), []);
        }
        finally { if (mine == _turn) { Asking = false; if (!Known) Changed?.Invoke(); } }
    }
    private DateTimeOffset Until(J j) => _now() + TimeSpan.FromSeconds(Math.Clamp(j.D("again_in") ?? 86400, 1, 86400) + 0.5);

    /// <param name="j">What the server said, now or earlier today.</param>
    /// <param name="day">The day it was asked on.</param>
    /// <param name="told">Something newer meanwhile: then this is nobody's.</param>
    /// <param name="keep">It isn't kept yet.</param>
    private async Task Took(J j, string day, int told, bool keep = true)
    {
        if (!Known || !Same(j, _is))
        {
            var art = new Dictionary<string, object>();
            var (look, place) = (LookOf(j), PlaceOf(j));
            foreach (var d in new[] { place?.Picture, place?.Press?.Picture, look?.Garland, look?.Charm }.OfType<DayPicture>())
                if (!art.ContainsKey(d.Url) && (_art.GetValueOrDefault(d.Url) ?? await Bring(hub, d.Url)) is { } a) art[d.Url] = a;
            if (told != _told) return;
            Put(j, art);
        }
        else if (told != _told) return;
        else { var another = _is.S("day") != j.S("day"); _is = j; if (another) Changed?.Invoke(); }
        if (!keep) { _on ??= day; return; }
        _on = day;
        Keep(j, day);
    }
    private static bool Same(J a, J b) => a["look"].ToString() == b["look"].ToString() && a["place"].ToString() == b["place"].ToString();
    private void Keep(J j, string day) => hub.Prefs[Kept] = J.Obj(("on", day), ("now", j), ("opened", hub.Prefs[Kept].Said("opened")));

    private void Put(J j, Dictionary<string, object> art)
    {
        (_is, _art, Known) = (j, art, true);
        var (look, place) = (LookOf(j), PlaceOf(j));
        Look = look is null ? null : look with { Garland = Here(look.Garland), Charm = Here(look.Charm) };
        Place = Here(place?.Picture) is null ? null : place! with { Press = Here(place.Press?.Picture) is null ? null : place.Press };
        Changed?.Invoke();
        DayPicture? Here(DayPicture? d) => d is not null && art.ContainsKey(d.Url) ? d : null;
    }

    private static Festive? LookOf(J j)
    {
        var l = j["look"];
        if (!l.IsObject) return null;
        var o = l["opening"];
        return new(DayPicture.Of(l["pictures"]["garland"]), DayPicture.Of(l["pictures"]["charm"]), l.S("title"), !o.IsObject ? null : new(o.S("words"), Ways.Contains(o.S("moves")) ? o.S("moves") : null,
            [.. o.Strings("shapes").Where(Forms.Contains)], [.. o.Strings("colours").Where(c => Colour().IsMatch(c)).Select(c => uint.Parse(c[1..], NumberStyles.HexNumber, CultureInfo.InvariantCulture))]));
    }
    [GeneratedRegex("^#[0-9a-fA-F]{6}$")] private static partial Regex Colour();

    /// <summary>The first of a kind that is known here, and only that one.</summary>
    private static Greeting? PlaceOf(J j)
    {
        foreach (var x in j["place"].Items)
            if (Kinds.Contains(x.S("kind")) && x.Said("id") is { } id && DayPicture.Of(x["picture"]) is { } p)
                return new(id, x.S("title"), p, x.S("alt"), DayPicture.Of(x["press"]["picture"]) is { } then ? new(then, x["press"].S("alt"), x["press"].S("label")) : null);
        return null;
    }

    /// <summary>What moves now: once a day on this PC. Null: nothing, or it was seen.</summary>
    public Flourish? Open()
    {
        if (Look?.Opening is not { } o || _is.Said("day") is not { } day || hub.Prefs[Kept].S("opened") == day) return null;
        hub.Prefs[Kept] = (hub.Prefs[Kept] is { IsObject: true } k ? k : J.Obj()).With("opened", day);
        return o;
    }

    /// <summary>Away with all of it, on all their devices, until it is over.</summary>
    public async Task Close(Greeting g)
    {
        var (mine, told, day) = (_turn, ++_told, Day);
        var none = _is.With("look", J.Null).With("place", J.Arr());
        Put(none, []);
        Keep(none, day);
        try
        {
            var j = await hub.Api.Post(At("/api/today/close"), J.Obj(("id", g.Id)));
            if (mine == _turn && j.IsObject) { _again = Until(j); await Took(j, day, told); }
        }
        catch (ApiError) { if (mine == _turn) Heard(); }
    }

    /// <summary>They are signed out.</summary>
    public void Forget()
    {
        _turn++; _told++;
        (_is, _art, _on, _read, _looks, _wanted, _asked, _again, _after, First) = (J.Null, [], null, false, false, false, null, null, null, null);
        (Look, Place, Known, Asking) = (null, null, false, false);
        Changed?.Invoke();
    }
}

/// <summary>
/// The place on the page that shows while no chat is open, for as long as it is there. Beetle opens with that page, so nothing
/// jumps in late: the first answer is waited for, for a moment and with the room kept free, and one that takes longer is for
/// the next time somebody comes to the page. After that it follows by itself.
/// </summary>
public sealed class Spot : IDisposable
{
    private readonly Today _t;
    private bool _open, _late, _gone;
    private string? _without;
    public Greeting? Shows { get; private set; }
    /// <summary>Its room is kept, and nothing stands in it.</summary>
    public bool Waits { get; private set; }
    public event Action? Changed;

    public Spot(Today t)
    {
        _t = t;
        _open = !t.Known;
        t.Changed += Look;
        Find();
        if (Waits) _ = Patient(t.First!.Value + Today.Patience - t.Now);
    }
    private async Task Patient(TimeSpan left) { await Task.Delay(left + TimeSpan.FromMilliseconds(1)); if (!_gone && Waits) { _late = true; Look(); } }

    private void Look()
    {
        var was = (Shows, Waits);
        Find();
        if (was != (Shows, Waits)) Changed?.Invoke();
    }
    private void Find()
    {
        var over = _t.First is { } first && _t.Now - first >= Today.Patience;
        if (!_t.Known)
        {
            // (Nobody looked yet, so nobody waits.)
            if (_t.First is not null && (over || !_t.Asking)) _late = true;
            (Shows, Waits) = (null, _t.Asking && !_late);
            return;
        }
        if (_open) { _open = false; if (_late || over) _without = Sign(_t.Place); }
        (Shows, Waits) = (_t.Place is { } p && Sign(p) != _without ? p : null, false);
    }
    private static string? Sign(Greeting? g) => g is null ? null : g.Id + g.Title;
    public void Dispose() { _gone = true; _t.Changed -= Look; }
}

/// <summary>Settings → General → Celebrations. Its words are the server's. The choice and the birthday are the person's, on all their devices.</summary>
public sealed class Celebrations(Hub hub)
{
    private const string At = "/api/celebrations";
    public J State { get; private set; } = J.Null;
    private J Birth => State["birthday"];
    public string Title => State.Said("title") ?? "Celebrations";
    public string Show => State.S("show");
    public IReadOnlyList<(string Id, string Words)> Choices => State.List("choices", c => (c.S("id"), c.S("title")));
    public string? About => State["choices"].Items.FirstOrDefault(c => c.S("id") == Show)?.Said("text");
    public string BirthTitle => Birth.Said("title") ?? "Celebrate my birthday";
    public bool On => Birth.B("on");
    public string? Day => Birth.Said("day");
    /// <summary>What is said below the birthday: it is asked for, or it says what happens on it and where to change it.</summary>
    public string? BirthText => !State.IsObject ? null : Day is null ? Birth["add"].Said("text") : string.Join(" ", new[] { Filled(Birth.Said("text")), Birth["change"].Said("text") }.OfType<string>());
    /// <summary>Where what stands in brackets leads.</summary>
    public string? Url => Birth["change"].Said("url") is { } u && Uri.TryCreate(u, UriKind.Absolute, out var at) && (at.Scheme == "https" || at.IsLoopback) ? u : null;
    /// <summary>The words of the choice of a day and a month. Null: there is none to make.</summary>
    public J? Add => Birth["add"] is { IsObject: true } a ? a : null;

    private string? Filled(string? text) => text?.Replace("{date}", TrustWords.LongDay(Day), StringComparison.Ordinal);
    public async Task Load() => State = await hub.Api.Get(At);
    /// <summary>Answers a sentence to show once, or null.</summary>
    private async Task<string?> Put(J what) { State = await hub.Api.Put(At, what); return Filled(State.Said("said")); }
    public Task<string?> Choose(string show) => Put(J.Obj(("show", show)));
    public Task<string?> Birthday(bool on) => Put(J.Obj(("birthday", on)));
    public Task<string?> Born(int month, int day) => Put(J.Obj(("day", $"{month:00}-{day:00}")));
    /// <summary>29 February is one of them.</summary>
    public static int Days(int month) => DateTime.DaysInMonth(2000, month);
    /// <summary>"Change it in your [Silicon Account], and …": what is in the brackets is the link.</summary>
    public static IEnumerable<(string Words, bool Link)> Pieces(string text)
    {
        var (from, to) = (text.IndexOf('['), text.IndexOf(']'));
        return from < 0 || to < from ? [(text, false)] : [(text[..from], false), (text[(from + 1)..to], true), (text[(to + 1)..], false)];
    }
}
