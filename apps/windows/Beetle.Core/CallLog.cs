namespace Beetle.Core;

// The calls of a chat, among its messages where they happened, and one of them opened: who was on it, its recording and
// what was said. Beetle's server says what each was, in words, the same for all of its apps (server/calllog.js).

/// <summary>A call between the messages of a chat (<c>GET …/calls</c>, and <c>call.log</c> of the feed as it changes).</summary>
public sealed record CallCard
{
    public string RingId { get; init; } = "";
    public string At { get; init; } = "";
    public string State { get; init; } = "ended";
    /// <summary>going, answered, missed, declined, or unanswered (one they placed).</summary>
    public string How { get; init; } = "answered";
    /// <summary>They placed it.</summary>
    public bool Mine { get; init; }
    public bool Video { get; init; }
    /// <summary>How long it was, when somebody talked.</summary>
    public int? Ms { get; init; }
    /// <summary>"Missed call from Ana", "You called the group"; and under it "4 min", "No answer".</summary>
    public string Text { get; init; } = "";
    public string Note { get; init; } = "";
    /// <summary>What calling again is called: "Call back", "Call again", "Call group".</summary>
    public string? Back { get; init; }
    /// <summary>It goes on, and they can come onto it.</summary>
    public bool Join { get; init; }

    public CallCard() { }
    public CallCard(J j)
    {
        RingId = j.S("ringid"); At = j.S("at"); State = j.Said("state") ?? "ended"; How = j.Said("how") ?? "answered"; Mine = j.B("mine"); Video = j.B("video");
        Ms = j.Io("ms"); Text = j.S("text"); Note = j.S("note"); Back = j.Said("back"); Join = j.B("join");
    }

    public J Json => J.Obj(("ringid", RingId), ("at", At), ("state", State), ("how", How), ("mine", Mine), ("video", Video), ("ms", Ms), ("text", Text), ("note", Note), ("back", Back), ("join", Join));

    public bool Over => State == "ended";
    public bool Going => How == "going";
    /// <summary>Nobody talked: the card itself offers to call.</summary>
    public string? Offers => How is "missed" or "declined" or "unanswered" ? Back : null;
    public string Words => string.Join(", ", new[] { Text, Note }.Where(s => !s.IsBlank()));
    public string Icon => How is "missed" or "declined" ? "phone-x" : Video ? "video-camera" : Mine ? "phone-outgoing" : "phone-incoming";
}

public static class CallLog
{
    /// <summary>Where the calls of a chat go among its messages, of which these are the times, oldest first: the calls right before each of them by its place, and after the last of them under their count.</summary>
    public static Dictionary<int, List<CallCard>> Among(IReadOnlyList<CallCard> calls, IReadOnlyList<string?> times)
    {
        var o = new Dictionary<int, List<CallCard>>();
        var next = 0;
        void Put(int i) { if (!o.TryGetValue(i, out var at)) o[i] = at = []; at.Add(calls[next++]); }
        for (var i = 0; i < times.Count && next < calls.Count; i++)
        {
            if (When.Parse(times[i]) is not { } t) continue;
            while (next < calls.Count && (When.Parse(calls[next].At) ?? DateTimeOffset.MinValue) <= t) Put(i);
        }
        while (next < calls.Count) Put(times.Count);
        return o;
    }

    /// <summary>The calls there are of a chat, with <paramref name="now"/> put in their place by time. One that was there already is as it is now.</summary>
    public static List<CallCard> With(IEnumerable<CallCard> now, IEnumerable<CallCard> had)
    {
        var fresh = now.Where(c => c.RingId.Length > 0 && c.At.Length > 0).ToList();
        var ids = fresh.Select(c => c.RingId).ToHashSet();
        return [.. had.Where(c => !ids.Contains(c.RingId)).Concat(fresh).OrderBy(c => c.At, StringComparer.Ordinal).ThenBy(c => c.RingId, StringComparer.Ordinal)];
    }

    /// <summary>The same once Beetle has said which there are of a stretch of time: none besides those.</summary>
    public static List<CallCard> With(IEnumerable<CallCard> all, string from, string? until, IEnumerable<CallCard> had) =>
        With(all, had.Where(c => string.CompareOrdinal(c.At, from) < 0 || until is not null && string.CompareOrdinal(c.At, until) >= 0));
}

/// <summary>
/// The calls of one chat, as far back as its messages are held. The newest ones kept on this PC show at once; Beetle is
/// asked once the messages are there, and never waited for: Silicon Ring may be slow or away.
/// </summary>
/// <param name="reaches">When the oldest message held was said; "" when nothing of the chat comes before those held, null while there is none.</param>
public sealed class ChatCalls(Hub hub, string key, string path, Func<string?> reaches, Action changed)
{
    private const int Keep = 60;
    /// <summary>How long after a try that failed the next one is, twice as long each time.</summary>
    public static TimeSpan Patience { get; set; } = TimeSpan.FromSeconds(4);

    // (One that went on when it was last heard of is over by now, or Beetle says so itself.)
    private List<CallCard> _all = [.. hub.Drafts.Calls(key).Where(c => c.Over)];
    /// <summary>Beetle said which there are from this time on ("": all of them). Null: not asked yet.</summary>
    private string? _have;
    private CancellationTokenSource? _asking;
    /// <summary>The messages were read afresh: what is asked for now may be old.</summary>
    private int _turn;
    /// <summary>What the feed said while Beetle was asked: newer than its answer.</summary>
    private readonly List<CallCard> _heard = [];

    /// <summary>The ones to show among the messages held, oldest first.</summary>
    public IReadOnlyList<CallCard> Shown => _all.Count == 0 || reaches() is not { } from ? [] : from.Length == 0 ? _all : [.. _all.Where(c => string.CompareOrdinal(c.At, from) >= 0)];

    /// <summary>The messages were read again, from their end: a call may have gone unheard meanwhile.</summary>
    public void Again() { _turn++; _have = null; Ask(); }

    /// <summary>An earlier page of them is there: so are the calls of its time.</summary>
    public void Reach() { if (_turn > 0) Ask(); }

    public void Stop() { _asking?.Cancel(); _asking = null; }

    /// <summary><c>call.log</c> of the feed: one was placed, goes on with others, or is over.</summary>
    public void Told(J call)
    {
        var c = new CallCard(call);
        if (_asking is not null) _heard.Add(c);
        Show(CallLog.With([c], _all));
    }

    private void Show(List<CallCard> now)
    {
        if (now.SequenceEqual(_all)) return;
        _all = now;
        hub.Drafts.SaveCalls(key, now.Where(c => c.Over).TakeLast(Keep));
        changed();
    }

    private async void Ask()
    {
        if (_asking is not null) return;
        var mine = _asking = new CancellationTokenSource();
        try { await Read(mine.Token); } catch (OperationCanceledException) { }
        if (_asking == mine) _asking = null;
    }

    private async Task Read(CancellationToken ct)
    {
        // What this Beetle can do may still be on its way when a chat is the first thing opened.
        for (var i = 0; i < 50 && !hub.Repo.Features.CallLog; i++) await Task.Delay(100, ct);
        var wait = TimeSpan.Zero;
        while (hub.Repo.Features.CallLog && reaches() is { } from && (_have is null || string.CompareOrdinal(from, _have) < 0))
        {
            var (until, asked) = (_have, _turn);
            _heard.Clear();
            try
            {
                var j = await hub.Api.Get($"{path}/calls?since={from.Enc()}{(until is null ? "" : "&until=" + until.Enc())}", ct);
                ct.ThrowIfCancellationRequested();
                Show(CallLog.With(CallLog.With(_heard, j.List("calls", x => new CallCard(x))), from, until, _all));
                if (asked == _turn) _have = from;
                wait = TimeSpan.Zero;
            }
            // Not theirs to read, or a Beetle without it: no later try would say otherwise.
            catch (ApiError e) when (e.Status is >= 400 and < 500 and not 429) { return; }
            catch (ApiError)
            {
                wait = TimeSpan.FromTicks(Math.Clamp(wait.Ticks * 2, Patience.Ticks, Patience.Ticks * 15));
                await Task.Delay(wait, ct);
            }
        }
    }
}

/// <summary>Somebody a call was about.</summary>
/// <param name="Stays">When they came and left, as often as they did.</param>
/// <param name="Note">What became of who never was on it: "No answer", "Declined".</param>
public sealed record CallPerson(Who Who, List<(string From, string? To)> Stays, bool Placed, bool Removed, string Note)
{
    public CallPerson(J j) : this(new Who(j), j["stays"].Items.Where(s => s.So("from") is not null).Select(s => (s.S("from"), s.So("to"))).ToList(), j.B("placed"), j.B("removed"), j.S("note")) { }
    public string Name => Who.Me ? "You" : Who.Label;

    /// <summary>"Called · 2:20 AM – 2:45 AM", and again where they came back.</summary>
    public string Words
    {
        get
        {
            var times = Stays.Select(s => (From: When.Clock(s.From), To: s.To is null ? null : When.Clock(s.To))).Select(s => s.To is null ? $"since {s.From}" : s.From == s.To ? s.From : $"{s.From} – {s.To}").ToList();
            return string.Join(" · ", new[] { Placed ? "Called" : "", times.Count == 0 ? Note : string.Join(", ", times), Removed ? "Removed" : "" }.Where(s => !s.IsBlank()));
        }
    }
}

/// <summary>How the recording of a call is now: ready, making, archived, restoring or failed.</summary>
public sealed record CallRecording(string State, int? Ms = null, string? ReadyBy = null)
{
    public CallRecording(J j) : this(j.S("state"), j.Io("ms"), j.So("ready_by")) { }

    /// <summary>What there is to say while it can't be played.</summary>
    public string? Words => State switch
    {
        "ready" => null,
        "making" => "The recording is being made. It is here in a moment.",
        "archived" => "The recording is in Silicon Ring’s archive. Getting it back takes up to 12 hours.",
        "restoring" => "The recording is on its way from Silicon Ring’s archive." + (When.Parse(ReadyBy) is { } t ? $" It is here by {t.ToLocalTime():ddd} {t.ToLocalTime():t}." : ""),
        _ => "This call could not be recorded.",
    };
}

/// <param name="Waiting">Its words are still being written down.</param>
public sealed record CallVoicemail(int? Ms, string Text, bool Waiting, bool Ready, Who From, bool Mine)
{
    public CallVoicemail(J j) : this(j.Io("ms"), j.S("text"), j.B("waiting"), j.B("ready"), new Who(j["from"]), j.B("mine")) { }
}

/// <summary>Something said on a call, and when from its start.</summary>
public sealed record CallLine(int Ms, Who From, string Text)
{
    public CallLine(J j) : this(j.I("ms"), new Who(j["from"]), j.S("text")) { }
    public string Name => From.Me ? "You" : From.Label;
}

/// <summary>A call, opened (<c>GET /api/calls/:ringid/past</c>): what Silicon Ring lets this person have of it.</summary>
public sealed record CallPast(CallCard Call, List<CallPerson> People, CallRecording? Recording, CallVoicemail? Voicemail, List<CallLine> Lines)
{
    public CallPast(J j) : this(new CallCard(j["call"]), j.List("people", x => new CallPerson(x)), j.Opt("recording", x => new CallRecording(x)), j.Opt("voicemail", x => new CallVoicemail(x)), j.List("lines", x => new CallLine(x))) { }

    /// <summary>"Friday 1 January, 10:13 PM · 4 min".</summary>
    public static string Said(CallCard c)
    {
        var day = When.Parse(c.At)?.ToLocalTime() is { } t ? $"{t.ToString(t.Year == DateTime.Now.Year ? "dddd d MMMM" : "dddd d MMMM yyyy")}, {t:t}" : "";
        return string.Join(" · ", new[] { day, c.Note }.Where(s => !s.IsBlank()));
    }

    /// <summary>"4:05", "1:04:05".</summary>
    public static string Clock(int ms) { var s = Math.Max(0, ms / 1000); return s < 3600 ? $"{s / 60}:{s % 60:00}" : $"{s / 3600}:{s / 60 % 60:00}:{s % 60:00}"; }

    /// <summary>What is copied and shared: what the call was, and each line with who said it and when.</summary>
    public string Copied => $"{Call.Text}\n{Said(Call)}\n\n{string.Concat(Lines.Select(l => $"[{Clock(l.Ms)}] {l.From.Label}: {l.Text}\n"))}";

    /// <summary>The lines with all of these words in them, by whoever said them. All of them for no words.</summary>
    public List<CallLine> Found(string q)
    {
        var words = Split(q);
        return words.Length == 0 ? Lines : Lines.Where(l => words.All(w => new[] { l.Text, l.Name, l.From.Label }.Any(t => t.Contains(w, StringComparison.CurrentCultureIgnoreCase)))).ToList();
    }

    /// <summary>A line cut where the words looked for begin and end.</summary>
    public static List<(string Text, bool Hit)> Marked(string text, string q)
    {
        var words = Split(q);
        var o = new List<(string, bool)>();
        var at = 0;
        while (at < text.Length)
        {
            var (i, n) = words.Select(w => (At: text.IndexOf(w, at, StringComparison.CurrentCultureIgnoreCase), w.Length)).Where(x => x.At >= 0).DefaultIfEmpty((At: text.Length, 0)).MinBy(x => x.At);
            if (i > at) o.Add((text[at..i], false));
            if (n == 0) break;
            o.Add((text[i..Math.Min(text.Length, i + n)], true));
            at = i + n;
        }
        return o;
    }

    private static string[] Split(string q) => q.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);

    /// <summary>What its recording or voicemail is called as a file, before what kind of file it is.</summary>
    public string File(string title, bool voicemail = false) => voicemail ? $"Voicemail from {Voicemail?.From.Label ?? "Someone"}" : $"{(title.IsBlank() ? "Call" : $"Call with {title}")} {Call.At[..Math.Min(10, Call.At.Length)]}";
}
