namespace Beetle.Core;

/// <summary>
/// How somebody stands with Beetle (docs/trust.md): what has to be settled before it opens, when they were born and the terms;
/// or that they were turned away, or their account is paused, closed or leaving. And while they use it, what is about to
/// change and what was decided. All words are the server's. Of a birth date nothing is kept, counted or logged here.
/// </summary>
public sealed class Trust
{
    private readonly Hub _hub;
    private string _told = "";
    private int _turn;

    /// <summary>Where what an app keeps of somebody who was turned away lies: on this PC, whoever signs in.</summary>
    public const string Kept = "age_keep";

    /// <summary>The server's whole answer. Null: it wasn't read yet.</summary>
    public J? Now { get; private set; }
    public ApiError? Problem { get; private set; }
    /// <summary>They were turned away and have nothing here: Beetle ended the sign-in with that answer, and the page stays until they have read it.</summary>
    public bool Out { get; private set; }
    public bool Must => _hub.Repo.Me?.Must == true;
    /// <summary>"ok", "away", "paused", "closed", "leaving".</summary>
    public string State => Now?.Said("state") ?? "ok";
    /// <summary>What was settled or decided and they haven't looked at yet.</summary>
    public int News => Now is { } t ? t["news"].I("reports") + t["news"].I("acts") : 0;
    /// <summary>The card in the list of chats: "coming", "remind", or nothing.</summary>
    public string? Card => Now is not { } t || t.B("must") || State != "ok" ? null : t["coming"]["items"].Items.Count > 0 ? "coming" : t["remind"].IsObject ? "remind" : null;

    public Blocks Blocks { get; }

    /// <summary>It is another thing now than before.</summary>
    public event Action? Changed;
    /// <summary>Of the feed: "report", "act", "my_data".</summary>
    public event Action<string>? Heard;

    public Trust(Hub hub)
    {
        _hub = hub;
        Blocks = new(hub);
        hub.Repo.Fed += Feed;
        hub.Repo.SignedOut += Forget;
    }

    private void Feed(J ev)
    {
        switch (ev.Type)
        {
            case "trust": _ = Ask(); break;
            case "blocks": _ = Blocks.Read(); break;
            case "report" or "act" or "my_data": Heard?.Invoke(ev.Type); if (ev.Type != "my_data") _ = Ask(); break;
        }
    }
    private void Forget() { (Now, Problem, Out, _told) = (null, null, false, ""); _turn++; Blocks.Forget(); }

    /// <summary>Reads how it stands. A failure is said, and what was known stays.</summary>
    public async Task Ask()
    {
        if (Out || _hub.Session.Current is not { } who) return;
        var turn = ++_turn;
        try
        {
            var t = await _hub.Api.Get("/api/trust");
            // The decision can come as its id alone: what it says is in the list of them.
            if (t["act"].Text is { } id) t = t.With("act", (await Acts()).FirstOrDefault(a => a.S("id") == id));
            if (who.Is(_hub.Session.Current) && turn == _turn) Take(t);
        }
        catch (ApiError e)
        {
            if (turn != _turn || !who.Is(_hub.Session.Current)) return;
            Problem = e;
            Changed?.Invoke();
        }
    }

    private void Take(J t)
    {
        _turn++;
        // (It is sealed anew each time, and says nothing by itself.)
        if (t.Said("keep") is { } keep) { _hub.Prefs[Kept] = keep; t = t.With("keep", null); }
        var (told, was) = (t.ToString(), Problem);
        (Now, Problem) = (t, null);
        if (t.S("state") == "away" && t["on"].IsNull) { Out = true; _hub.Repo.StopFeed(); _hub.Accounts?.Deaf(_hub); }
        _hub.Repo.Stands(t);
        if (told == _told && was is null) return;
        _told = told;
        Changed?.Invoke();
    }

    /// <summary>The day somebody was born, as they confirmed it. It goes into this one request and nowhere else.</summary>
    public async Task Born(string day) => Take(await _hub.Api.Post("/api/trust/age", J.Obj(("birth", day))));
    public async Task Agree(string version, IEnumerable<string> ticks) => Take(await _hub.Api.Post("/api/trust/agree", J.Obj(("version", version), ("ticks", J.Texts(ticks)))));
    /// <summary>"coming", "remind", "reports" or "acts" was read.</summary>
    public async Task Seen(string what) => Take(await _hub.Api.Post("/api/trust/seen", J.Obj(("what", what))));

    // ---------- decisions of our team ----------

    public async Task<IReadOnlyList<J>> Acts() => (await _hub.Api.Get("/api/trust/acts"))["items"].Items;
    /// <summary>What they say against one, once. Answers the decision as it is with that.</summary>
    public async Task<J> Object(string act, string words)
    {
        var said = (await _hub.Api.Post($"/api/trust/acts/{act.Enc()}/object", J.Obj(("words", words))))["act"];
        if (Must) await Ask();
        return said;
    }

    public async Task<IReadOnlyList<J>> Reports() => (await _hub.Api.Get("/api/reports"))["items"].Items;
    /// <summary>They see it differently: somebody looks once more.</summary>
    public async Task<J> Again(string report, string words) => (await _hub.Api.Post($"/api/reports/{report.Enc()}/again", J.Obj(("words", words))))["report"];

    /// <summary>Takes back that they leave, and answers a line to say once.</summary>
    public async Task<string?> Stay()
    {
        var said = (await _hub.Api.Delete("/api/my-data/leave")).Said("said");
        await Ask();
        return said;
    }

    /// <summary>They have read that they can't come in. Beetle ended the sign-in already: here it goes too, with all of it.</summary>
    public void Leave() { _hub.Drafts.Clear(); _hub.Repo.Forget(); }

    /// <summary>What the server answers to everything of an account that has something to settle first, or may not use Beetle.</summary>
    internal static bool Stops(string? code) => code is "agree_first" or "too_young" or "account_paused" or "account_closed" or "account_leaving";
}

/// <summary>Whom this account blocked, and the words for it. Messages and calls of theirs are held back by Beetle; here they are folded up.</summary>
public sealed class Blocks(Hub hub)
{
    private IReadOnlyList<J> _items = [];
    public IReadOnlyList<Who> All { get; private set; } = [];
    /// <summary>Every text of blocking. Nothing in it until they were read.</summary>
    public J Words { get; private set; } = J.Null;
    public bool Known => !Words.IsNull;
    public event Action? Changed;

    public bool Has(Who? w) => w is not null && All.Any(x => x.Id == w.Id || x.Uuid is not null && x.Uuid == w.Uuid);
    /// <summary>Calls of theirs are still on their way to being blocked.</summary>
    public bool Rings(string id) => _items.FirstOrDefault(x => x.S("id") == id) is { } b && b["calls"].Flag == false;
    public string? Since(string id) => _items.FirstOrDefault(x => x.S("id") == id)?.Said("at");

    internal void Forget() => (_items, All, Words) = ([], [], J.Null);

    public async Task Read()
    {
        if (hub.Session.Current is not { } who) return;
        J j;
        try { j = await hub.Api.Get("/api/blocks"); } catch (ApiError) { return; }
        if (who.Is(hub.Session.Current)) Took(j);
    }
    /// <summary>The same where it has to be there: what went wrong is said.</summary>
    public async Task Needs() { if (!Known) Took(await hub.Api.Get("/api/blocks")); }

    private void Took(J j)
    {
        Words = j["words"];
        Set(j["items"].Items);
    }
    private void Set(IReadOnlyList<J> items) { _items = items; All = [.. items.Select(x => new Who(x))]; Changed?.Invoke(); }

    /// <summary>Blocks somebody. Answers the silicons of this account that were shared with them, which blocking doesn't take away.</summary>
    public async Task<IReadOnlyList<(string Handle, string Name)>> Add(string id)
    {
        var said = await hub.Api.Put($"/api/blocks/{id.Enc()}", J.Obj());
        Set([said["block"], .. _items.Where(x => x.S("id") != said["block"].S("id"))]);
        return [.. said["still"]["guests"].Items.Select(g => (g.S("handle"), g.S("name")))];
    }
    public async Task Take(string id)
    {
        await hub.Api.Delete($"/api/blocks/{id.Enc()}");
        Set([.. _items.Where(x => x.S("id") != id)]);
    }
    /// <summary>Takes a guest out of a silicon of this account.</summary>
    public Task Out(string handle, string id) => hub.Api.Delete($"/api/silicons/{handle.Enc()}/share/guests/{id.Enc()}");

    /// <summary>A message in a group that is folded up: of somebody they blocked.</summary>
    public bool Folds(Entry e) => All.Count > 0 && e is { Mine: false, Bubbly: true } && Has(e.From);

    /// <summary>Whether somebody can be blocked: not oneself, not a silicon one looks after, and nobody twice.</summary>
    public bool May(Who w) => (w.Id.StartsWith("c:", StringComparison.Ordinal) || w.Id.StartsWith("si:", StringComparison.Ordinal)) && w.Id != hub.Repo.MyId && !hub.Repo.Mine(w) && !Has(w);
}

/// <summary>What somebody they blocked wrote in a group: one line for as many messages as follow each other, until it is opened.</summary>
public sealed record Fold(Who Who, IReadOnlyList<string> Ids)
{
    public bool Takes(Entry e) => e.From?.Id == Who.Id;
    public Fold And(Entry e) => this with { Ids = [.. Ids, e.Id] };
    public bool Same(Fold o) => Who == o.Who && Ids.SequenceEqual(o.Ids);
}

/// <summary>"Your data": a copy of what is somebody's, and deleting their account. It is asked for again while a copy is made, as an account that was stopped hears nothing.</summary>
public sealed class MyData : IDisposable
{
    private readonly Hub _hub;
    private CancellationTokenSource? _wait;
    private bool _over;
    /// <summary>How often it is looked at while a copy is made.</summary>
    internal static TimeSpan Every = TimeSpan.FromSeconds(4);

    public J? All { get; private set; }
    public ApiError? Problem { get; private set; }
    public event Action? Changed;

    public MyData(Hub hub) { _hub = hub; hub.Trust.Heard += Heard; }
    private void Heard(string what) { if (what == "my_data") _ = Read(); }

    public J Copy => All?["copy"] ?? J.Null;
    public J Leave => All?["leave"] ?? J.Null;
    /// <summary>Something has to be settled before they can go: an organization needs another owner, or a sign-in there.</summary>
    public J? Wall => Leave["blocked"].IsObject ? Leave["blocked"] : Leave["orgs"].Items.Select(o => o["must"]).FirstOrDefault(m => m.IsObject);
    /// <summary>They typed their id, which makes it sure.</summary>
    public bool Sure(string typed) => Leave.Said("confirm") is { } id && typed.Trim().Equals(id, StringComparison.OrdinalIgnoreCase);

    public async Task Read()
    {
        ApiError? wrong = null;
        J? all = null;
        try { all = await _hub.Api.Get("/api/my-data"); } catch (ApiError e) { wrong = e; }
        if (_over) return;
        if (all is not null) Take(all); else { Problem = wrong; Changed?.Invoke(); if (All is not null && wrong!.Soft) Later(Every * 3); }
    }

    private void Take(J all)
    {
        var same = Problem is null && All?.ToString() == all.ToString();
        (All, Problem) = (all, null);
        if (!same) Changed?.Invoke();
        if (Copy.S("state") == "making") Later(Every); else _wait?.Cancel();
    }

    private async void Later(TimeSpan time)
    {
        _wait?.Cancel();
        var wait = _wait = new();
        try { await Task.Delay(time, wait.Token); } catch (OperationCanceledException) { return; }
        if (!_over) await Read();
    }

    /// <summary>Begins a copy. The words stay, which that answer doesn't say again.</summary>
    public async Task Make()
    {
        var copy = (await _hub.Api.Post("/api/my-data/copy"))["copy"];
        if (!_over && All is { } all) Take(all.With("copy", copy.With("words", Copy["words"])));
    }
    /// <summary>The same where there is none yet, or the last one didn't work.</summary>
    public Task Begin() => Copy.S("state") is "none" or "failed" ? Make() : Task.CompletedTask;

    public Task Download(Stream to, Action<long, long?>? got = null) => _hub.Api.Download(Copy.S("file"), to, default, got);

    /// <param name="silicons">Whether their silicons' ids go too. Null: they have none.</param>
    public async Task Go(bool? silicons)
    {
        await _hub.Api.Post("/api/my-data/leave", J.Obj(("confirm", Leave.S("confirm")), ("silicons", silicons is { } s ? s ? "delete" : "keep" : null)));
        await _hub.Trust.Ask();
    }

    public void Dispose() { _over = true; _wait?.Cancel(); _hub.Trust.Heard -= Heard; }
}

/// <summary>What a report is about, as its addresses take it.</summary>
public static class About
{
    public static J Message(string chat, string message, IEnumerable<string>? also = null) => J.Obj(("type", "message"), ("chat", chat), ("message", message), ("also", J.Texts(also ?? [])));
    public static J Of(Who w) => J.Obj(("type", w.IsSilicon ? "silicon" : "person"), ("id", w.Id));
    public static J Group(string cid) => J.Obj(("type", "group"), ("chat", cid));
    public static J Invite(string link) => J.Obj(("type", "invite"), ("link", link));
}

/// <summary>
/// A report in three steps: what is wrong, what our team will see, and thanks. What is sent was fetched by the server and is
/// shown word for word before anything goes. Nothing of it is kept here.
/// </summary>
public sealed class Reporting(Hub hub, J about)
{
    public enum Step { Opening, Kind, Sees, Thanks }

    public Step At { get; private set; }
    public J Words { get; private set; } = J.Null;
    public IReadOnlyList<J> Kinds => Words["kinds"].Items;
    public J? Kind { get; private set; }
    /// <summary>What stands over the field for their words. A kind that has a line of its own can't go without them.</summary>
    public string Over => Kind?.Said("words") ?? Words.S("words");
    public bool Ready => Kind?.Said("words") is null || More.Trim().Length > 0;
    /// <summary>What will be sent, as the server showed it.</summary>
    public J Look { get; private set; } = J.Null;
    /// <summary>What a message says goes along.</summary>
    public bool Whole { get; private set; } = true;
    /// <summary>What they add, and the answers to what is asked for a kind besides.</summary>
    public string More { get; set; } = "";
    public Dictionary<string, J> Asks { get; } = [];
    /// <summary>The field that is missing something.</summary>
    public string? Missing { get; private set; }
    public J Said { get; private set; } = J.Null;
    public ApiError? Problem { get; private set; }
    public event Action? Changed;

    private void To(Step at, ApiError? wrong = null) { (At, Problem) = (at, wrong); Changed?.Invoke(); }

    public async Task Open()
    {
        try { Words = await hub.Api.Get("/api/reports/kinds"); To(Step.Kind); } catch (ApiError e) { To(Step.Opening, e); }
    }
    public void Pick(string kind) { Kind = Kinds.FirstOrDefault(k => k.S("id") == kind); Missing = null; To(Step.Kind); }
    public void Back() => To(Step.Kind);

    /// <summary>On to what our team will see.</summary>
    public Task Next() => Read(true);
    /// <summary>Leaves out what the message says, or takes it in again.</summary>
    public Task With(bool whole) => Read(whole);
    private async Task Read(bool whole)
    {
        if (Kind is null) return;
        Look = await hub.Api.Post("/api/reports/look", J.Obj(("about", about), ("words", whole), ("kind", Kind.S("id"))));
        Whole = whole;
        To(Step.Sees);
    }

    public async Task Send()
    {
        if (!Ready) return;
        Missing = null;
        try
        {
            Said = await hub.Api.Post("/api/reports", J.Obj(("look", Look.S("look")), ("kind", Kind!.S("id")), ("words", More.Trim()), ("asks", Asks.Aggregate(J.Obj(), (all, a) => all.With(a.Key, a.Value)))));
            To(Step.Thanks);
        }
        // It was open for a day: it is read anew, and they look at it once more.
        catch (ApiError e) when (e.Code == "look_again") { await Read(Whole); To(Step.Sees, e); }
        catch (ApiError e) { Missing = e.Code == "asked" ? e.Body["error"]["details"].Said("ask") : null; To(Step.Sees, e); }
    }
}
