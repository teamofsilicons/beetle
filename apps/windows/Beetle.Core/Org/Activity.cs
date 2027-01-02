using System.Globalization;

namespace Beetle.Core.Org;

/// <summary>How much somebody did with one silicon, or with all of them.</summary>
public sealed record Much(int Sent, int Got, int Calls, int Seconds)
{
    public Much(J j) : this(j.I("sent"), j.I("got"), j.I("calls"), j.I("seconds")) { }
    public string Messages => Words.Count(Sent, "message");
    /// <summary>"2 calls, 10 min". Empty without any.</summary>
    public string CallsSaid => Calls == 0 ? "" : $"{Words.Count(Calls, "call")}, {Long(Seconds)}";
    public static string Long(int seconds) => seconds < 60 ? "under a minute" : seconds < 5400 ? $"{Math.Round(seconds / 60.0)} min" : $"{(seconds / 3600.0).ToString("0.#", CultureInfo.InvariantCulture)} h";
}

/// <summary>When somebody was in Beetle and how much. Never what was said.</summary>
public sealed record ActiveOne(Who Who, DateTimeOffset? Seen, int Days, Much Much, List<string> Devices, List<(Who Who, Much Much)> Silicons)
{
    public ActiveOne(J j) : this(new Who(j.S("id"), Called(j), j.Said("pfp"), "carbon", j.S("uuid")), When.Parse(j.Said("last_seen")), j.I("days"), new(j), [.. j.Strings("devices").Select(SignedIn.KindName)],
        j.List("silicons", s => (new Who("si:" + s.S("handle"), s.Said("name") ?? s.S("handle"), s.Said("pfp"), "silicon", null, s.Said("seed")), new Much(s)))) { }
    // Who has left keeps their name. Somebody under 18 has none any more.
    private static string Called(J j) => j.Said("name") is { } n && n != j.S("id") ? n : AccountMenu.Bare(j.S("id"));
    /// <summary>Those who were here last come first.</summary>
    public static List<ActiveOne> All(J answer) => [.. answer.List("people", x => new ActiveOne(x)).OrderByDescending(p => p.Seen ?? default)];
}

/// <summary>One column of the picture of messages: a day, or a week where there are many.</summary>
public sealed record DayBar(DateOnly From, DateOnly To, int Sent, int Calls, int Seconds)
{
    public string Named => From == To ? $"{From:dddd d MMMM}" : $"{From:d MMM} to {To:d MMM}";
    public string Says => string.Join(", ", new[] { Words.Count(Sent, "message"), new Much(Sent, 0, Calls, Seconds).CallsSaid.OrNull() }.OfType<string>());

    /// <param name="answer">What <c>/api/org/activity</c> said.</param>
    public static List<DayBar> All(J answer)
    {
        var days = answer["by_day"].Items.Select(d => (At: DateOnly.TryParse(d.S("day"), CultureInfo.InvariantCulture, out var t) ? t : default, D: d)).Where(d => d.At != default).ToList();
        var size = days.Count > 45 ? 7 : 1;
        var bars = new List<DayBar>();
        // Whole weeks are counted back from today: what is left over is the first one.
        for (var end = days.Count; end > 0; end -= size)
        {
            var some = days[Math.Max(0, end - size)..end];
            bars.Insert(0, new(some[0].At, some[^1].At, some.Sum(d => d.D.I("sent")), some.Sum(d => d.D.I("calls")), some.Sum(d => d.D.I("seconds"))));
        }
        return bars;
    }
}

/// <summary>Something that was changed in the organization, and who did it, as Beetle words it.</summary>
public sealed record Event(string Id, string At, string Text)
{
    public Event(J j) : this(j.S("id"), j.S("at"), j.S("text")) { }
}

/// <summary>How far back, and which team: it stays while one goes about in Settings.</summary>
public sealed class ActivityLook
{
    public int Days { get; set; } = 30;
    public string Team { get; set; } = "";
    public static readonly IReadOnlyList<(string Value, string Words)> Spans = [("7", "7 days"), ("30", "30 days"), ("90", "90 days")];
    /// <summary>What "Show more" brought, by the log it belongs to.</summary>
    internal Dictionary<string, (List<Event> Items, string? Before)> Older { get; } = [];
}

/// <summary>
/// When an organization's people were in Beetle and how much, one of them, or only oneself; and for who runs it, what was changed
/// and by whom.
/// </summary>
public sealed class Activity : IDisposable
{
    private readonly Hub _hub;
    public Hub Hub => _hub;
    private readonly string? _who;
    private readonly bool _own;
    public OrgRead Read { get; }
    public ActivityLook Look => _hub.Org.Activity;

    /// <param name="hub">The account.</param>
    /// <param name="who">One person. Null: everybody they may see.</param>
    /// <param name="own">It is about themself: the page every member has.</param>
    public Activity(Hub hub, string? who = null, bool own = false)
    {
        (_hub, _own, _who) = (hub, own, own ? hub.Repo.Me?.Account?.Uuid : who);
        Read = new(hub, Needs());
    }
    public void Dispose() => Read.Dispose();

    private string More => _who is not null ? $"&person={_who.Enc()}" : Look.Team.Length > 0 ? $"&team={Look.Team.Enc()}" : "";
    private static string Since(int days) => DateTime.UtcNow.AddDays(1 - days).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    private string LogAt => $"/api/org/log?limit=30{More}";
    /// <summary>The whole log as a table, as it is chosen here.</summary>
    public string Csv => $"/api/org/log.csv{(More.Length == 0 ? "" : "?" + More[1..])}";
    private Need[] Needs() => [new("activity", $"/api/org/activity?from={Since(Look.Days)}{More}"), new("log", LogAt), .. _own ? [] : new Need[] { new("teams", "/api/org/teams"), new("members", "/api/org/members") }];

    public Task Far(int days) { Look.Days = days; return Read.Of(Needs()); }
    public Task In(string team) { Look.Team = team; return Read.Of(Needs()); }

    public List<ActiveOne> People => ActiveOne.All(Read["activity"]);
    public ActiveOne? One => People.FirstOrDefault(p => p.Who.Uuid == _who);
    public List<DayBar> Bars => DayBar.All(Read["activity"]);
    public List<Team> Teams => Team.All(Read["teams"]);
    /// <summary>Somebody as the organization knows them now. Null: they aren't in it any more, or this person doesn't see them.</summary>
    public Member? Now(string? uuid) => Member.All(Read["members"]).FirstOrDefault(m => m.Uuid == uuid);
    /// <summary>"Last here 14:20 · 6 days", or that they aren't in it any more.</summary>
    public string About(ActiveOne p) => string.Join(" · ", new[] { Here(p).OrNull(), Words.Count(p.Days, "day") }.OfType<string>());
    public string Here(ActiveOne p) => Now(p.Who.Uuid) is { } m ? m.Last : Read["members"]["all"].Flag == true ? $"Not in {_hub.Repo.Space.Name} any more" : OrgWords.LastHere(false, p.Seen, false);

    // ---------- what was changed ----------

    private (List<Event> Items, string? Before)? Kept => Look.Older.TryGetValue(LogAt, out var k) ? k : null;
    public List<Event> Log { get { var first = Read["log"].List("items", x => new Event(x)); var ids = first.Select(e => e.Id).ToHashSet(); return [.. first, .. (Kept?.Items ?? []).Where(e => !ids.Contains(e.Id))]; } }
    private string? Before => Kept is { } k ? k.Before : Read["log"].Said("before");
    public bool HasMore => Before is not null;
    /// <summary>Silicon Organizations isn't answering, so what was changed there isn't in the list now.</summary>
    public bool Missing => Read["log"].Has("missing") && !Read["log"]["missing"].IsNull;
    public string Misses => Read["log"].S("why") == "admins_only" ? OrgWords.LogForAdmins : OrgWords.LogMisses;
    public IEnumerable<(string Day, List<Event> Items)> ByDay
    {
        get
        {
            List<Event> some = [];
            foreach (var e in Log) { if (some.Count > 0 && !When.SameDay(some[0].At, e.At)) { yield return (When.DayLine(some[0].At), some); some = []; } some.Add(e); }
            if (some.Count > 0) yield return (When.DayLine(some[0].At), some);
        }
    }
    public async Task ShowMore()
    {
        if (Before is not { } before) return;
        var at = LogAt;
        var got = await _hub.Api.Get($"{at}&before={before.Enc()}");
        Look.Older[at] = ([.. Kept?.Items ?? [], .. got.List("items", x => new Event(x))], got.Said("before"));
    }
}

public static partial class OrgWords
{
    public const string WhenNotWhat = "This shows when and how much, not what was said. What people did in other apps isn’t here.";
    public static string SeenOfYou(string org) => $"What {org}’s admins see about you";
    public const string SamePage = "The same page they see, with only you on it. We keep it for 90 days.";
    public const string NotYourMessages = "They don’t see your messages. A silicon keeps a log of its work, and what you wrote to it can be in there: whoever looks after that silicon can open it, and that is noted.";
    public const string LogMisses = "What was changed at Silicon Organizations is missing here right now: it isn’t answering.";
    public const string LogForAdmins = "What was changed at Silicon Organizations is only for admins to see.";
}
