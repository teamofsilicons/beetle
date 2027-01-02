namespace Beetle.Core;

public sealed record Command(string Name, string Icon, string Hint);

/// <summary>An answer that failed, and, when Beetle was what stopped it, the message it was for.</summary>
public sealed record FailedTurn(Entry Turn, Entry? Asked);
public sealed record Suggestion(string Kind, string Id, string Title, string Detail = "", string? Icon = null, Who? Who = null, string? Image = null);
public sealed record Editing(string Id, string Was, string Snippet);

/// <summary>Who is typing. Beetle says so again every few seconds, so one not heard about for ten goes by itself.</summary>
public sealed class Typers
{
    public static readonly TimeSpan Patience = TimeSpan.FromSeconds(10);
    private readonly List<(string Id, string Name, DateTimeOffset Until)> _all = [];
    public IReadOnlyList<string> Names => _all.Select(t => t.Name).ToList();
    public DateTimeOffset? Next => _all.Count == 0 ? null : _all.Min(t => t.Until);

    public void Heard(string id, string name, bool on, DateTimeOffset? now = null)
    {
        var at = _all.FindIndex(t => t.Id == id);
        if (!on) { if (at >= 0) _all.RemoveAt(at); return; }
        var one = (id, name, (now ?? DateTimeOffset.UtcNow) + Patience);
        if (at >= 0) _all[at] = one; else _all.Add(one);
    }
    public bool Stopped(string id) => _all.RemoveAll(t => t.Id == id) > 0;
    public void Clear() => _all.Clear();
    public void Expire(DateTimeOffset? now = null) => _all.RemoveAll(t => t.Until <= (now ?? DateTimeOffset.UtcNow));
}

/// <summary>A thread read a page at a time: the newest first, the pages before it as the reader goes up.</summary>
public static class Pages
{
    /// <summary>What stays above the newest page, read again: the messages held from the pages before it.</summary>
    public static List<Entry> Above(List<Entry> held, List<Entry> page)
    {
        if (page.Count == 0) return [];
        var ids = page.Select(e => e.Id).ToHashSet();
        var cut = held.FindIndex(e => ids.Contains(e.Id));
        return cut < 0 ? [] : held.Take(cut).Where(e => string.CompareOrdinal(e.At ?? "", page[0].At ?? "") <= 0).ToList();
    }

    /// <summary>The page before, put above what is held: none twice.</summary>
    public static List<Entry> Older(List<Entry> page, List<Entry> held)
    {
        var seen = held.Select(e => e.Id).ToHashSet();
        return [.. page.Where(e => seen.Add(e.Id)), .. held];
    }

    /// <summary>The thread from its newest page on: what a chat opened again starts from.</summary>
    public static List<Entry> Newest(List<Entry> held, string? first)
    {
        var i = first is null ? -1 : held.FindIndex(e => e.Id == first);
        return i > 0 ? held[i..] : held;
    }
}

/// <summary>One file on its way to Beetle: how much of it has gone.</summary>
public sealed class Upload(long size)
{
    public long Size { get; private set; } = size;
    public long Sent { get; private set; }
    public DateTimeOffset Began { get; } = DateTimeOffset.UtcNow;
    public CancellationTokenSource Stop { get; } = new();
    public Task Task { get; set; } = Task.CompletedTask;
    public double Part => Size > 0 ? Math.Min(1, (double)Sent / Size) : 0;
    public string Words => Acts.UploadWords(Sent, Size, (DateTimeOffset.UtcNow - Began).TotalSeconds);
    public void Told(long sent, long all) { if (Size <= 0) Size = all; if (sent > Sent) Sent = sent; }
}

[Flags]
public enum Part { None = 0, Thread = 1, Live = 2, Composer = 4, Input = 8, Header = 16, Suggestions = 32, Uploads = 64, Typing = 128, Custom = 256 }

/// <summary>The chats that were open lately stay in memory: going back to one shows it at once.</summary>
public sealed class Chats(Hub hub)
{
    private readonly Dictionary<string, Chat> _known = [];
    private readonly List<string> _recent = [];

    public Chat Of(string key)
    {
        _recent.Remove(key);
        _recent.Add(key);
        if (_known.TryGetValue(key, out var m) && m.Owner is { } had && had.Same(hub.Session.Current)) return m;
        m = _known[key] = new Chat(hub, key);
        while (_recent.Count > 6 && _recent.Select(k => _known.GetValueOrDefault(k)).FirstOrDefault(c => c is { Visible: false, Busy: false }) is { } old) { _recent.Remove(old.Key); _known.Remove(old.Key); }
        return m;
    }

    public Chat? Known(string key) => _known.GetValueOrDefault(key);

    public void ForgetAll() { foreach (var c in _known.Values.ToList()) c.Stop(); _known.Clear(); _recent.Clear(); }

    /// <summary>The list says another device changed a draft: the open chat reads it.</summary>
    public void RefreshDrafts(IEnumerable<RailItem> items)
    {
        foreach (var i in items) if (_known.TryGetValue(i.Key, out var c) && c.Visible && hub.Drafts.State(i.Key).NeedsRead(i)) c.SyncDraft();
    }

    /// <summary>Online again, or just started: drafts that never reached Beetle go now.</summary>
    public void ResumeDrafts()
    {
        if (hub.Session.Current is null) return;
        foreach (var key in hub.Drafts.Pending().Distinct())
        {
            var s = hub.Drafts.State(key);
            if (s.Change is not null) hub.Repo.DraftChanged(key, s);
            Of(key).SyncDraft();
        }
    }
}

/// <summary>
/// One chat: a silicon's (<c>s:handle</c>) or any Silicon DM chat (<c>c:conversation</c>). It reads the
/// thread, follows its stream (server/routes-chat.js), and sends what the carbon writes with a nonce, so
/// a send tried again arrives once. What is typed and what is not sent yet is kept on this PC as it changes.
/// </summary>
public sealed class Chat
{
    public const int MaxText = 40_000, MaxFiles = 100;

    /// <summary>The path of a chat: its silicon's or its conversation's.</summary>
    public static string PathOf(string key) => HandleOf(key) is { } h ? $"/api/silicons/{h.Enc()}" : $"/api/chats/{(key.Length > 2 ? key[2..] : key).Enc()}";
    public static string? HandleOf(string key) => key.StartsWith("s:", StringComparison.Ordinal) ? key[2..] : null;

    private readonly Hub _hub;
    private Repo Repo => _hub.Repo;
    private Api Api => _hub.Api;
    private Drafts Drafts => _hub.Drafts;

    public string Key { get; }
    public string? Handle { get; }
    public bool Silicon => Handle is not null;
    public string Base { get; }
    public SignIn? Owner { get; }
    /// <summary>What a silicon added to this chat: buttons, panels and colours.</summary>
    public Interface Interface { get; }
    /// <summary>The calls of this chat, among the messages held.</summary>
    public ChatCalls Calls { get; }

    /// <summary>What of the chat changed. Always raised on the thread that made the chat.</summary>
    public event Action<Part>? Changed;
    /// <summary>A message arrived from someone else while this chat was on screen.</summary>
    public event Action<Entry>? Arrived;
    /// <summary>A command picked or typed; the window runs it (some open a panel or the call).</summary>
    public event Action<Command, string>? Ran;

    public RailItem? Item { get; private set; }
    public bool Gone { get; private set; }
    public SiliconSpec? Spec { get; private set; }
    public ChatInfo? Info { get; private set; }
    public List<Entry> Entries { get; private set; } = [];
    public string? Older { get; private set; }
    public bool TopKnown { get; private set; }
    public bool HasOlder => TopKnown && Older is not null;
    public bool LoadingOlder { get; private set; }
    public List<Outgoing> Out { get; private set; } = [];
    public Live? Live { get; private set; }
    public Blocked? Blocked { get; private set; }
    public string? State { get; private set; }
    public Typers Typing { get; } = new();
    public bool Loading { get; private set; } = true;
    public string? Problem { get; private set; }
    public bool Disconnected { get; private set; }
    public bool Visible { get; private set; }
    public string? LastSent { get; private set; }

    public string Input { get; private set; } = "";
    public int Caret { get; private set; }
    public Reply? Reply { get; private set; }
    public List<Attachment> Attachments { get; private set; } = [];
    public Dictionary<string, Upload> Uploads { get; } = [];
    public string? Model { get; set; }
    public List<Suggestion> Suggestions { get; private set; } = [];
    public Editing? Editing { get; private set; }
    public Draft? OtherDraft { get; private set; }
    public string? DraftIssue { get; private set; }

    private readonly Dictionary<string, (string, string?)> _early = [];
    private readonly Dictionary<string, Task> _sending = [];
    private List<Who> _found = [];
    private CancellationTokenSource? _open;
    private CancellationTokenSource? _looking, _typingWatch;
    private DateTimeOffset _lastTyping = DateTimeOffset.MinValue;
    private string? _pageFirst;
    private int _read;
    private bool _blockedSaid, _refresh, _peeked, _syncing, _again, _delayed, _resting;
    private int _keys;

    public string? Cid => Item?.Cid ?? (Silicon ? null : Key[2..]);
    public string Title => Item?.Title.OrNull() ?? Info?.Title.OrNull() ?? Spec?.Name ?? Key[2..];
    public bool Group => Item?.IsGroup == true || Info?.Kind == "group";
    public Who Who => Item?.Who ?? Spec?.Who ?? new Who(Silicon ? "si:" + Handle : Key[2..], Title, null, Silicon ? "silicon" : null);
    public bool Guest => (Item?.Role ?? Spec?.Role) == "guest";
    /// <summary>Whether they can let somebody in to this silicon: whoever looks after it; in an organization whom it lets, or who may invite people to all of it.</summary>
    public bool MayLetIn => Silicon && (Spec?.OrgId is null ? !Guest : Spec.Can.Guests || Repo.Me?.Can.Invite == true);
    public bool Working => Live is not null;
    /// <summary>In use though not on screen: something of it is still on its way.</summary>
    public bool Busy => _syncing || _delayed || _resting || Uploads.Count > 0 || _sending.Count > 0;
    /// <summary>Someone on this Beetle wrote first, and the carbon has not kept or removed the chat yet.</summary>
    public bool Asked => (Repo.Loaded ? Repo.Item(Key) : Item)?.Asks == true || Repo.RequestOf(Cid) is not null;

    /// <summary>They blocked whoever it is with: it is folded up, and nothing can be written in it.</summary>
    public bool Shut => !Group && (_hub.Trust.Blocks is { Known: true } b ? b.Has(Who) : Item?.Blocked == true);

    internal Chat(Hub hub, string key)
    {
        _hub = hub;
        Key = key;
        Handle = HandleOf(key);
        Base = PathOf(key);
        Interface = new Interface(hub.Api, Base) { NameOf = id => Named(id) };
        Interface.Changed += () => Tell(Part.Custom);
        Calls = new ChatCalls(hub, key, Base, () => TopKnown && Older is null ? "" : Entries.FirstOrDefault()?.At, () => Tell(Part.Thread));
        Owner = hub.Session.Current;
        Item = Repo.Item(key);
        State = Item?.State;
        Restore(Drafts.State(key));
        Out = Drafts.Outbox(key);
        var kept = Drafts.Thread(key);
        if (kept.Count > 0) { Entries = kept; Loading = false; }
    }

    private void Tell(Part p) => Changed?.Invoke(p);
    private bool Mine => Owner is not null && Owner.Same(_hub.Session.Current);
    // Never under the name of whoever signed in after them.
    private void KeepThread() { if (Mine) Drafts.SaveThread(Key, Entries); }

    // ---------- on screen, and off it ----------

    public void Start()
    {
        Visible = true;
        Gone = false;
        Item = Repo.Item(Key) ?? Item;
        Repo.Focus(Key, Cid);
        if (_open is not null) return;
        var open = _open = new CancellationTokenSource();
        Entries = Pages.Newest(Entries, _pageFirst);
        Loading = true;
        SyncDraft();
        Repo.Fed += OnFeed;
        _ = Load(true);
        _ = Follow(open.Token);
        _ = Silicon ? LoadSpec() : LoadInfo();
        _ = Interface.Load();
        // What was on its way when the app last closed goes now (the nonce keeps it from arriving twice).
        foreach (var o in Out.Where(o => !o.Failed).ToList()) Deliver(o.Nonce);
    }

    public void Stop()
    {
        if (!Visible && _open is null) return;
        Visible = false;
        Rested();
        if (Drafts.State(Key) is { Change: not null, Other: null }) SyncDraft();
        _read++;
        _open?.Cancel();
        _open = null;
        Repo.Fed -= OnFeed;
        if (Repo.Focused == Key) Repo.Focus(null, null);
        _looking?.Cancel();
        _typingWatch?.Cancel();
        Typing.Clear();
        Suggestions = [];
        Calls.Stop();
        KeepThread();
    }

    /// <summary>Beetle's window is in front again with this chat open: what came for it is read here.</summary>
    public void Resumed()
    {
        if (!Visible) return;
        SyncDraft();
        Repo.Focus(Key, Cid);
        if (!Loading || _refresh || _peeked) _ = Load(true);
    }

    private async Task Follow(CancellationToken ct)
    {
        try { await foreach (var ev in Api.Stream($"{Base}/events", ct)) { if (ct.IsCancellationRequested) return; OnEvent(ev); } }
        catch (OperationCanceledException) { }
    }

    // ---------- reading ----------

    /// <param name="looked">They opened it, or came back to it. Read again for any other reason it stays as unread as it was.</param>
    public async Task Load(bool looked = false)
    {
        Loading = true;
        // One that waits in Requests is only looked at: whoever wrote is not told.
        _peeked = !(looked && _hub.Attention.InFront) || Repo.RequestOf(Cid) is not null;
        var version = ++_read;
        var last = Entries.LastOrDefault()?.Id;
        try
        {
            var h = new History(await Api.Get($"{Base}/chat{(_peeked ? "?peek=1" : "")}"));
            if (version != _read) return;
            Loading = false;
            // A live arrival or deletion overtook this answer: read again from the new end.
            if (Entries.LastOrDefault()?.Id != last && last is not null) { _ = Again(looked); Tell(Part.Thread); return; }
            Take(h.Entries, true, h.Older);
            _refresh = false;
            if (Silicon) { Live = h.Live; if (!_blockedSaid) Blocked = h.Blocked; }
            Problem = null;
            KeepThread();
        }
        catch (ApiError e)
        {
            if (version != _read) return;
            Loading = false;
            if (Entries.Count == 0) Problem = e.Saying;
            if (e.Soft) { _refresh = true; _ = Again(looked); }
        }
        Tell(Part.Thread | Part.Live | Part.Header);
    }

    private async Task Again(bool looked)
    {
        var at = _read;
        await Task.Delay(TimeSpan.FromSeconds(4));
        if (Visible && at == _read) await Load(looked);
    }

    private async Task LoadSpec()
    {
        try
        {
            var s = new SiliconSpec(await Api.Get($"/api/silicons/{Handle!.Enc()}"));
            Spec = s;
            State = s.State ?? State;
            Repo.Took(s);
            Model ??= Models().Default;
            Tell(Part.Header | Part.Composer);
        }
        catch (ApiError) { }
        if (Item?.Cid is not null) await LoadInfo();
    }

    public async Task LoadInfo()
    {
        if (Cid is not { } c) return;
        try { Info = new ChatInfo(await Api.Get($"/api/chats/{c.Enc()}")); Tell(Part.Header | Part.Thread); } catch (ApiError) { }
    }

    /// <summary>The chat's newest page, read again. <paramref name="said"/>: Beetle told what comes before it.</summary>
    private void Take(List<Entry> list, bool said, string? older)
    {
        var ids = list.Select(e => e.Id).ToHashSet();
        var head = TopKnown ? Pages.Above(Entries, list) : [];
        var kept = head.Select(e => e.Id).ToHashSet();
        var wasFirst = Entries.FirstOrDefault()?.Id;
        // What arrived in the last moments while it was read stays; anything older it lacks was deleted.
        var newest = list.Select(e => e.At ?? "").DefaultIfEmpty("").Max(StringComparer.Ordinal)!;
        var extra = Entries.Where(e => !ids.Contains(e.Id) && !kept.Contains(e.Id) && string.CompareOrdinal(e.At ?? "", newest) > 0).ToList();
        var named = Entries.Where(e => e.Nonce is not null).GroupBy(e => e.Id).ToDictionary(g => g.Key, g => g.First().Nonce);
        var next = head;
        foreach (var x in list)
        {
            var e = x.Nonce is null && named.TryGetValue(x.Id, out var n) ? x with { Nonce = n } : x;
            if (_early.Remove(e.Id, out var r)) e = Bump(e, r.Item1, r.Item2);
            next.Add(e);
        }
        Entries = next;
        foreach (var e in extra) Insert(e);
        _pageFirst = list.FirstOrDefault()?.Id;
        if (kept.Count == 0)
        {
            if (said) { Older = older; TopKnown = true; }
            else if (Entries.FirstOrDefault()?.Id != wasFirst) { TopKnown = false; Older = null; }
        }
        var nonces = list.Select(e => e.Nonce).OfType<string>().ToHashSet();
        if (Out.RemoveAll(o => nonces.Contains(o.Nonce)) > 0) SaveOut();
        Calls.Again();
    }

    public async Task LoadOlder()
    {
        if (!HasOlder || LoadingOlder) return;
        LoadingOlder = true;
        var cursor = Older!;
        try
        {
            var j = await Api.Get($"{Base}/chat?before={cursor.Enc()}");
            if (!TopKnown || Older != cursor) return;
            Entries = Pages.Older(j.List("entries", x => new Entry(x)), Entries);
            Older = j.Said("older") is { } o && o != cursor ? o : null;
            Calls.Reach();
        }
        catch (ApiError e) when (e.Status == 404) { if (Older == cursor) Older = null; }
        catch (ApiError) { await Task.Delay(3000); }
        finally { LoadingOlder = false; Tell(Part.Thread); }
    }

    /// <summary>A message found elsewhere (pinned, searched for): pages are read until it is held. False when it never comes.</summary>
    public async Task<bool> Reach(Entry e)
    {
        for (var i = 0; i < 40 && Entries.All(x => x.Id != e.Id); i++)
        {
            if (!HasOlder || string.CompareOrdinal(Entries.FirstOrDefault()?.At ?? "", e.At ?? "") < 0) return false;
            while (LoadingOlder) await Task.Delay(50);
            var had = Entries.Count;
            await LoadOlder();
            if (Entries.Count == had) return false;
        }
        return Entries.Any(x => x.Id == e.Id);
    }

    // ---------- what comes ----------

    /// <summary>One event of the chat's stream (open to tests).</summary>
    public void OnEvent(J ev)
    {
        // The turns of a silicon's other sessions name no carbon, and are never part of this chat.
        if (ev.Type.StartsWith("turn.", StringComparison.Ordinal) && ev.Said("carbon") is null) return;
        switch (ev.Type)
        {
            case Api.Dropped: Disconnected = true; Tell(Part.Header); break;
            case Api.Opened:
                if (Disconnected) { _refresh = true; SyncDraft(); _ = Interface.Load(); }
                Disconnected = false;
                if (!Loading || _refresh) _ = Load();
                Tell(Part.Header);
                break;
            case "status" when ev["status"].So("state") is { } s: State = s; Tell(Part.Header); break;
            case "message" when ev["entry"].IsObject:
                var e = new Entry(ev["entry"]);
                Take(e);
                if (e.Role == "divider") { Live = null; Tell(Part.Live); }
                break;
            case "message.gone" when ev.So("id") is { } id: Drop(id); break;
            case "reaction": SetReactions(ev.S("id"), ev.List("reactions", x => new Reaction(x))); break;
            case "history":
                if (ev["entries"].IsArray)
                {
                    _read++;
                    Loading = _refresh = false;
                    Take(ev.List("entries", x => new Entry(x)), ev.Has("older"), ev.Said("older"));
                    KeepThread();
                }
                if (Silicon && ev.Has("live")) Live = ev.Opt("live", x => new Live(x));
                if (Silicon && ev.Has("blocked")) Blocked = ev.Opt("blocked", x => new Blocked(x));
                Problem = null;
                Tell(Part.Thread | Part.Live | Part.Header);
                break;
            case "blocked" when Silicon:
                _blockedSaid = true;
                Blocked = ev.Opt("blocked", x => new Blocked(x));
                Tell(Part.Header);
                break;
            case "receipt": Receipt(ev.S("id"), ev.S("status"), ev.So("at")); break;
            case "unavailable": Problem = ev.So("message"); Tell(Part.Thread); break;
            case "turn.start": Live = new Live(ev["turn"].S("id"), ev["turn"].So("startedAt"), [], ""); Tell(Part.Live | Part.Header); break;
            case "turn.step" when ev["step"].IsObject:
                var step = new Step(ev["step"]);
                var l = Live ?? new Live(ev.S("turnId"), When.Iso(), [], "");
                var at = l.Steps.FindIndex(x => x.Id == step.Id);
                Live = l with { Steps = at >= 0 ? l.Steps.Select((x, i) => i == at ? step : x).ToList() : [.. l.Steps, step] };
                Tell(Part.Live);
                break;
            case "turn.text":
                l = Live ?? new Live(ev.S("turnId"), When.Iso(), [], "");
                Live = l with { Text = l.Text + ev.S("delta") };
                Tell(Part.Live);
                break;
            case "turn.end":
                Live = null;
                if (Silicon) Typing.Clear();
                if (ev["entry"].IsObject) Take(new Entry(ev["entry"]));
                Tell(Part.Live | Part.Typing | Part.Header);
                break;
            case "custom": case "storage": Interface.OnEvent(ev); break;
        }
    }

    private void OnFeed(J ev)
    {
        switch (ev.Type)
        {
            case "rail" when ev["item"].S("key") == Key: Item = Repo.Item(Key) ?? new RailItem(ev["item"]); Tell(Part.Header); break;
            case "rail.gone" when ev.So("key") == Key: Gone = true; Tell(Part.Header); break;
            case "conversation" when ev.So("key") == Key || ev.So("cid") == Cid: _ = LoadInfo(); break;
            case "call.log" when ev.So("key") == Key: Calls.Told(ev["call"]); break;
            case "typing" when ev.So("key") == Key:
                var id = ev.So("who") ?? ev["who"].So("id");
                if (id is null || id == Repo.MyId) return;
                Typing.Heard(id, ev["who"].So("name") ?? Known(id)?.Label ?? id[(id.IndexOf(':') + 1)..], ev.B("on"));
                WatchTyping();
                Tell(Part.Typing);
                break;
        }
    }

    private async void WatchTyping()
    {
        _typingWatch?.Cancel();
        if (Typing.Next is not { } next) return;
        var w = _typingWatch = new CancellationTokenSource();
        try { await Task.Delay(TimeSpan.FromSeconds(Math.Max(0.05, (next - DateTimeOffset.UtcNow).TotalSeconds)), w.Token); } catch (OperationCanceledException) { return; }
        Typing.Expire();
        Tell(Part.Typing);
        WatchTyping();
    }

    private static int Rank(string? s) => s switch { "sending" => -1, "sent" => 0, "delivered" => 1, "read" => 2, _ => -2 };
    private static string? Higher(string? a, string? b) => Rank(b) > Rank(a) ? b : a;
    private static Entry Bump(Entry e, string? status, string? at) => e with
    {
        Status = Higher(e.Status, status),
        DeliveredAt = e.DeliveredAt ?? (status is "delivered" or "read" ? at : null),
        ReadAt = e.ReadAt ?? (status == "read" ? at : null),
    };

    private void Receipt(string id, string status, string? at)
    {
        var i = Entries.FindIndex(e => e.Id == id);
        if (i < 0) { _early[id] = (status, at); return; }
        if (!Entries[i].Mine) return;
        Entries[i] = Bump(Entries[i], status, at);
        Tell(Part.Thread);
    }

    private void Take(Entry e)
    {
        var i = Entries.FindIndex(x => x.Id == e.Id);
        // One that changed and is not held here is from before what this PC read: no arrival.
        if (e.Changed && i < 0) return;
        var changed = e.Changed;
        if (_early.Remove(e.Id, out var r)) e = Bump(e, r.Item1, r.Item2);
        if (e.Mine && e.Nonce is { } n)
        {
            if (Out.FirstOrDefault(o => o.Nonce == n) is { } o && o.Attachments.Count == e.Attachments.Count)
                e = e with { Attachments = e.Attachments.Zip(o.Attachments, (g, s) => g.Local is null && s.Local is not null && g.Kind == s.Kind ? g with { Local = s.Local } : g).ToList() };
            if (Out.RemoveAll(x => x.Nonce == n) > 0) SaveOut();
        }
        if (e.From?.Id is { } from && Typing.Stopped(from)) Tell(Part.Typing);
        if (Silicon && e.Role == "silicon") Typing.Clear();
        if (i >= 0)
        {
            var was = Entries[i];
            Entries[i] = e with
            {
                Status = Higher(was.Status, e.Status), Changed = false, Nonce = e.Nonce ?? was.Nonce, DeliveredAt = e.DeliveredAt ?? was.DeliveredAt, ReadAt = e.ReadAt ?? was.ReadAt,
                // Only a message that changed comes with its reactions again.
                Reactions = e.Reactions.Count == 0 && !changed ? was.Reactions : e.Reactions,
            };
        }
        else
        {
            Insert(e);
            if (e is { Mine: false, Bubbly: true }) Arrived?.Invoke(e);
        }
        Tell(Part.Thread);
    }

    private void Insert(Entry e)
    {
        var at = e.At ?? "";
        var i = Entries.Count;
        while (i > 0 && at.Length > 0 && string.CompareOrdinal(Entries[i - 1].At ?? "", at) > 0) i--;
        Entries.Insert(i, e);
    }

    /// <summary>Out of the thread; a reply that quoted it says it is gone.</summary>
    private void Drop(string id)
    {
        Entries.RemoveAll(e => e.Id == id);
        for (var i = 0; i < Entries.Count; i++) if (Entries[i].Reply is { Gone: false } r && r.Id == id) Entries[i] = Entries[i] with { Reply = r with { Text = "", Gone = true } };
        if (Reply?.Id == id) CancelReply();
        if (Editing?.Id == id) EndEdit();
        Tell(Part.Thread);
    }

    // ---------- writing ----------

    // Whether the last change was one letter more; whether nothing is selected or half composed; the list that was closed with Esc.
    private bool _letter, _plain = true;
    private (char Mark, int At)? _shut;

    /// <summary>The words in the composer changed, or the caret moved.</summary>
    /// <param name="plain">Nothing is selected, and no word is being put together (Japanese, Chinese).</param>
    public void Typed(string text, int caret, bool plain = true)
    {
        var changed = text != Input;
        // The change and the caret after it may come one after the other.
        if (changed) _letter = text.Length == Input.Length + 1;
        var letter = _letter;
        if (!changed) _letter = false;
        Input = text;
        Caret = caret;
        _plain = plain;
        // ":smile:" typed in full becomes it at once. The name of one of their own stays: Silicon DM shows it as its picture.
        if (letter && plain && ChatWords.Whole(text, caret) is { } w && Repo.OwnEmoji.All(o => !o.Name.Equals(w.Name, StringComparison.OrdinalIgnoreCase)) && Emojis.Exact(w.Name) is { } e)
        {
            changed = true;
            SetInput(text[..w.At] + e + text[caret..], w.At + e.Length);
        }
        text = Input;
        Suggest();
        if (!changed) return;
        SaveDraft(typing: true);
        if (Editing is null && !Silicon && !text.IsBlank() && DateTimeOffset.UtcNow - _lastTyping > TimeSpan.FromSeconds(3)) { _lastTyping = DateTimeOffset.UtcNow; TypingOut(true); }
    }

    private void SetInput(string text, int? caret = null) { Input = text; Caret = caret ?? text.Length; (_letter, _plain, _shut) = (false, true, null); Tell(Part.Input); }

    public void InsertText(string s)
    {
        var at = Math.Clamp(Caret, 0, Input.Length);
        SetInput(Input[..at] + s + Input[at..], at + s.Length);
        Suggest();
        SaveDraft();
    }

    /// <summary>A link on a line of its own after what is written; it is shown as a card once sent.</summary>
    public void AddLink(string link) { SetInput($"{Input.TrimEnd()}{(Input.IsBlank() ? "" : "\n")}{link}"); Suggest(); SaveDraft(); }

    private async void TypingOut(bool on) { if (Cid is { } c) try { await Api.Post($"/api/chats/{c.Enc()}/typing", J.Obj(("on", on))); } catch (ApiError) { } }

    private void Restore(DraftState s)
    {
        var d = s.Draft ?? new Draft();
        OtherDraft = s.Other;
        Reply = d.ReplyTo is null ? null : Reply?.Id == d.ReplyTo ? Reply : new Reply(d.ReplyTo, null, new Who("", d.ReplyFrom ?? ""), d.ReplyText ?? "");
        Attachments = d.Attachments.ToList();
        if (Input != d.Text) SetInput(d.Text);
        Tell(Part.Composer);
    }

    /// <summary>The same chat was written in on another device meanwhile: the carbon picks which words stay.</summary>
    public void Resolve(bool useOther)
    {
        var s = Drafts.State(Key);
        if (s.Other is null || !Mine) return;
        var next = useOther ? new DraftState { Draft = s.Other, Version = s.OtherVersion } : s with { Version = s.OtherVersion, Other = null, OtherVersion = "" };
        if (!Drafts.Save(Key, next)) { Full(); return; }
        Repo.DraftChanged(Key, next);
        Restore(next);
        SyncDraft();
    }

    private void Full() => _hub.Say("We can’t save on this PC right now. Before you close the chat, please copy what you wrote, or make some room.");

    /// <summary>How long they have to have stopped typing for what they wrote to be a draft, to the list and to Beetle.</summary>
    public static TimeSpan Pause { get; set; } = TimeSpan.FromSeconds(1);

    /// <summary>It is kept here at every key. The rest waits until they stop for a moment; every key starts the wait again.</summary>
    private async void Rest()
    {
        var mine = ++_keys;
        _resting = true;
        await Task.Delay(Pause);
        if (mine != _keys) return;
        Rested();
        SyncDraft();
    }

    private void Rested()
    {
        if (!_resting) return;
        _keys++;
        _resting = false;
        if (Mine) Repo.DraftChanged(Key, Drafts.State(Key));
    }

    private bool SaveDraft(bool typing = false)
    {
        if (Editing is not null || !Mine) return false;
        var d = new Draft { Text = Input, ReplyTo = Reply?.Id, ReplyFrom = Reply?.From.Label, ReplyText = Reply?.Text, Attachments = Attachments.ToList() };
        var s = Drafts.State(Key);
        if (s.Draft is null ? d.IsEmpty : d.Same(s.Draft)) return true;
        s = s.Edited(d);
        if (!Drafts.Save(Key, s)) { Full(); return false; }
        if (typing && !d.IsEmpty && Visible) { Rest(); return true; }
        (_resting, _keys) = (false, _keys + 1);
        Repo.DraftChanged(Key, s);
        SyncDraft(!d.IsEmpty);
        return true;
    }

    public async void SyncDraft(bool soon = false)
    {
        if (!Mine) return;
        if (soon && Visible)
        {
            if (_delayed || _syncing) { _again |= _syncing; return; }
            _delayed = true;
            await Task.Delay(250);
            if (!_delayed) return;
            _delayed = false;
        }
        _delayed = false;
        if (_syncing) { _again = true; return; }
        _syncing = true;
        try { do { _again = false; } while (await SyncOnce() || _again); }
        finally { _syncing = false; }
    }

    /// <summary>One exchange with Beetle. True when the words changed meanwhile and must go again.</summary>
    private async Task<bool> SyncOnce()
    {
        if (!Mine) return false;
        var sent = Drafts.State(Key);
        if (sent.Other is not null || (Editing is not null && sent.Change is null)) return false;
        var missing = sent.Draft?.Attachments.Where(a => !a.Ready).ToList() ?? [];
        if (missing.Count > 0)
        {
            foreach (var a in missing) Send(a);
            if (Uploads.Count == 0) SetIssue("Draft saved only on this PC");
            return false;
        }
        if (sent.Change is not null && !sent.Attempted)
        {
            sent = sent with { Attempted = true };
            if (!Drafts.Save(Key, sent)) { Full(); return false; }
        }
        var url = $"{Base}/chat/draft?account={Owner!.AccountId.Enc()}";
        try
        {
            var r = sent.Change is null ? await Api.Get(url) : await Api.Put(url, sent.Request);
            if (!Mine) return false;
            var now = Drafts.State(Key);
            if (now.Answered(sent, r, Editing is not null) is not { } next) throw new ApiError(500, "bad_answer", "Beetle’s answer about the draft could not be read.");
            SetIssue(null);
            if (!next.Same(now))
            {
                if (!Drafts.Save(Key, next)) { Full(); return false; }
                Repo.DraftChanged(Key, next);
                if (Editing is null && !(next.Draft?.Same(now.Draft) ?? now.Draft is null)) Restore(next);
                if (OtherDraft != next.Other) { OtherDraft = next.Other; Tell(Part.Composer); }
            }
            return next.Change is not null && next.Change != sent.Change && next.Other is null && !_resting;
        }
        catch (ApiError)
        {
            if (!Mine) return false;
            var now = Drafts.State(Key);
            if (now.Change is not null && now.Draft is not null) SetIssue("Draft saved only on this PC");
            else if (now.Change is not null || now.Draft is not null || Repo.Item(Key)?.DraftPreview is not null) SetIssue("Couldn’t sync draft");
            return false;
        }
    }

    private void SetIssue(string? s) { if (DraftIssue == s) return; DraftIssue = s; Tell(Part.Composer); }

    private bool SaveOut() { if (Mine && Drafts.SaveOutbox(Key, Out)) return true; Full(); return false; }

    public void StartReply(Entry e)
    {
        EndEdit();
        var from = e.Mine ? new Who(Repo.MyId ?? "", "You") : e.Role == "silicon" ? Who : e.From ?? new Who("", "Someone");
        Reply = new Reply(e.Id, e.Code, from, Acts.Snippet(e));
        SaveDraft();
        Tell(Part.Composer);
    }

    public void CancelReply() { if (Reply is null) return; Reply = null; SaveDraft(); Tell(Part.Composer); }

    /// <summary>A message takes a hundred files at most: more go as more messages.</summary>
    public static List<Outgoing> Messages(string text, List<Attachment> files, string? replyTo, string? model) =>
        Enumerable.Range(0, Math.Max(1, (files.Count + MaxFiles - 1) / MaxFiles))
            .Select(i => Outgoing.New(i == 0 ? text : "", files.Skip(i * MaxFiles).Take(MaxFiles).ToList(), i == 0 ? replyTo : null, model)).ToList();

    /// <summary>Sends what is in the composer; a whole "/command" runs instead.</summary>
    public void Send()
    {
        var text = Input.Trim();
        if (Editing is not null) { SaveEdit(text); return; }
        if (Attachments.Count == 0 && text.StartsWith('/'))
        {
            var name = text[1..].Split((char[]?)null, 2)[0];
            if (Commands().FirstOrDefault(c => c.Name == name) is { } cmd)
            {
                SetInput("");
                Suggestions = [];
                SaveDraft();
                Tell(Part.Suggestions);
                Ran?.Invoke(cmd, text[(1 + name.Length)..].Trim());
                return;
            }
        }
        if (text.Length == 0 && Attachments.Count == 0) return;
        if (text.Length > MaxText) { _hub.Say("That message is too long (40,000 characters at most)."); return; }
        if (!Go(Messages(text, Attachments, Reply?.Id, Silicon ? Model : null))) return;
        SetInput("");
        Attachments = [];
        Reply = null;
        Suggestions = [];
        SaveDraft();
        Tell(Part.Composer | Part.Suggestions);
    }

    /// <summary>Words sent as they are, past the composer (a button of an interface, a notification's reply).</summary>
    public void Say(string text, string? replyTo = null) { if (text.Trim() is { Length: > 0 and <= MaxText } t) Go([Outgoing.New(t, null, replyTo, Silicon ? Model : null)]); }

    /// <summary>The last answer when it failed and something can be done about it: asked again, or looked at. Nothing once they went on.</summary>
    public FailedTurn? Failed
    {
        get
        {
            if (!Silicon || Live is not null || Out.Count > 0 || Entries.Count == 0 || Entries[^1] is not { Role: "silicon", Failed: true } last) return null;
            var asked = last.Cause == "stopped" ? Entries.LastOrDefault(e => e.Role != "silicon") : null;
            if (asked is not { Mine: true } || asked.Text.IsBlank()) asked = null;
            return asked is null && last.Detail is null ? null : new(last, asked);
        }
    }

    /// <summary>The same words once more. What came with them is found by the message it answers.</summary>
    public void AskAgain() { if (Failed?.Asked is { } a) Say(a.Text, a.Attachments.Count > 0 ? a.Id : a.Reply?.Id); }

    private bool Go(List<Outgoing> list)
    {
        Out.AddRange(list);
        if (!SaveOut()) { Out.RemoveRange(Out.Count - list.Count, list.Count); return false; }
        LastSent = list[^1].Nonce;
        foreach (var f in list.SelectMany(Counted.In).Distinct()) _hub.Measure.Feature(f);
        if (!Silicon) TypingOut(false);
        Tell(Part.Thread);
        foreach (var o in list) Deliver(o.Nonce);
        return true;
    }

    private void Mark(string nonce, bool waiting, bool failed)
    {
        var i = Out.FindIndex(o => o.Nonce == nonce);
        if (i < 0) return;
        Out[i] = Out[i] with { Waiting = waiting, Failed = failed };
        SaveOut();
        Tell(Part.Thread);
    }

    private void Deliver(string nonce)
    {
        if (Out.FirstOrDefault(o => o.Nonce == nonce) is not { } o || _sending.ContainsKey(nonce)) return;
        // Its files first: each goes to Beetle once, and the message follows the last of them.
        if (!o.Ready)
        {
            foreach (var a in o.Attachments.Where(a => !a.Ready && (a.Local is null || !Uploads.ContainsKey(a.Local))))
            {
                if (a.Local is null || !File.Exists(a.Local))
                {
                    Mark(nonce, false, true);
                    _hub.Say($"{a.Name.OrNull() ?? "A file"} is no longer on this PC.");
                    return;
                }
                Send(a);
            }
            return;
        }
        var going = Deliver(o);
        if (!going.IsCompleted) _sending[nonce] = going;
        async Task Deliver(Outgoing m)
        {
            try
            {
                for (var tries = 1; Mine; tries++)
                {
                    try
                    {
                        var e = new Entry(await Api.Post($"{Base}/chat?account={Owner!.AccountId.Enc()}", m.Body));
                        if (!Mine) return;
                        Take(e with { Nonce = e.Nonce ?? m.Nonce });
                        if (Item?.Request == true) { Item = Item with { Request = false }; Repo.Wrote(Key); Tell(Part.Header); }
                        else if (Repo.RequestOf(Cid) is not null) { Repo.Wrote(Key); Tell(Part.Header); }
                        return;
                    }
                    catch (ApiError e)
                    {
                        if (!Mine || Out.All(x => x.Nonce != m.Nonce)) return;
                        if (e.Soft && tries < 4) { await Task.Delay(TimeSpan.FromSeconds(1.5 * tries)); continue; }
                        Mark(m.Nonce, e.Soft, !e.Soft);
                        if (e.Soft) _hub.Outbox.Later(); else _hub.Say(e);
                        return;
                    }
                }
            }
            finally { _sending.Remove(m.Nonce); }
        }
    }

    public void Retry(string nonce) { Mark(nonce, false, false); Deliver(nonce); }

    public void Discard(string nonce)
    {
        if (Out.FirstOrDefault(o => o.Nonce == nonce) is not { } o) return;
        Out.Remove(o);
        foreach (var a in o.Attachments) if (a.Ref is null && a.Local is { } l && Uploads.Remove(l, out var u)) u.Stop.Cancel();
        SaveOut();
        Tell(Part.Thread);
    }

    /// <summary>A waiting message with files still to go, tried again from outside its page. True when it still waits.</summary>
    internal async Task<bool> Resend(string nonce)
    {
        if (Out.FirstOrDefault(x => x.Nonce == nonce) is not { } o) return false;
        Retry(nonce);
        foreach (var a in o.Attachments) if (a.Local is { } l && Uploads.TryGetValue(l, out var u)) await u.Task;
        if (_sending.TryGetValue(nonce, out var t)) await t;
        return Out.FirstOrDefault(x => x.Nonce == nonce)?.Waiting == true;
    }

    /// <summary>The outbox sent (or refused) one of this chat's while it was closed, or added one.</summary>
    internal void OutChanged() { Out = Drafts.Outbox(Key); Tell(Part.Thread); }

    // ---------- one message: its words changed, pinned, or deleted for everyone ----------

    public void StartEdit(Entry e)
    {
        if (!Acts.Held(e, Repo.Features.Dm)) return;
        EndEdit();
        CancelReply();
        Editing = new Editing(e.Id, Input, Acts.Snippet(e));
        SetInput(e.Text);
        Suggestions = [];
        Tell(Part.Composer | Part.Suggestions);
    }

    /// <summary>The last of the carbon's own messages that can be edited: what the Up key in an empty box edits.</summary>
    public Entry? LastEditable => Entries.LastOrDefault(e => Acts.For(e, Repo.Features).Contains(Act.Edit));

    public void EndEdit()
    {
        if (Editing is not { } ed) return;
        Editing = null;
        SetInput(ed.Was);
        Suggestions = [];
        SaveDraft();
        SyncDraft();
        Tell(Part.Composer | Part.Suggestions);
    }

    private void Set(string id, Func<Entry, Entry> how) { var i = Entries.FindIndex(e => e.Id == id); if (i >= 0) { Entries[i] = how(Entries[i]); Tell(Part.Thread); } }

    private async void SaveEdit(string text)
    {
        var id = Editing!.Id;
        if (Entries.FirstOrDefault(e => e.Id == id) is not { Code: { } code } was) { EndEdit(); return; }
        if (text.Length == 0) { _hub.Say("Write something, or delete the message."); return; }
        if (text.Length > MaxText) { _hub.Say("That message is too long (40,000 characters at most)."); return; }
        EndEdit();
        if (text == was.Text.Trim()) return;
        Set(id, e => e with { Text = text, Edited = true });
        try { var got = new Entry(await Api.Patch($"{Base}/chat/messages/{code.Enc()}", J.Obj(("text", text)))); if (got.Id == id) Take(got with { Changed = true }); }
        catch (ApiError e) { Set(id, x => x with { Text = was.Text, Edited = was.Edited }); _hub.Say(e); }
    }

    /// <summary>Gives a message an emoji, or takes one back: shown at once, put back if it did not go.</summary>
    public async Task React(Entry e, React r)
    {
        var was = Entries.FirstOrDefault(x => x.Id == e.Id)?.Reactions ?? e.Reactions;
        Set(e.Id, x => x with { Reactions = Acts.Reacted(was, r) });
        try { SetReactions(e.Id, (await Api.Put($"{Base}/chat/messages/{e.Id.Enc()}/reaction", r.Body)).List("reactions", x => new Reaction(x))); }
        catch (ApiError x) { SetReactions(e.Id, was); _hub.Say(x); }
    }

    private void SetReactions(string id, List<Reaction> list) => Set(id, e => e with { Reactions = list.Where(r => r.Emoji.Length > 0).ToList() });

    /// <summary>Pins or unpins a message for everyone in the chat.</summary>
    public async Task Pin(Entry e, bool on)
    {
        if (e.Code is not { } code) return;
        Set(e.Id, x => x with { Pinned = on ? new Pinned(Repo.MyId, When.Iso()) : null });
        try
        {
            var path = $"{Base}/chat/messages/{code.Enc()}/pin";
            var r = on ? await Api.Put(path, J.Obj()) : await Api.Delete(path);
            if (r["entry"].IsObject) Take(new Entry(r["entry"]) with { Changed = true });
        }
        catch (ApiError x) { Set(e.Id, y => y with { Pinned = e.Pinned }); _hub.Say(x); }
    }

    /// <summary>Deletes for everyone (the window asked first). One Beetle would not delete comes back where it was.</summary>
    public async Task Remove(IEnumerable<string> ids)
    {
        var list = Entries.Where(e => ids.Contains(e.Id) && e.Code is not null).ToList();
        var replies = Entries.Where(e => e.Reply is not null).ToDictionary(e => e.Id, e => e.Reply);
        foreach (var e in list) Drop(e.Id);
        ApiError? problem = null;
        foreach (var e in list)
        {
            try { await Api.Delete($"{Base}/chat/messages/{e.Code!.Enc()}"); }
            catch (ApiError x) when (x.Status == 404) { }
            catch (ApiError x)
            {
                problem ??= x;
                if (Entries.All(y => y.Id != e.Id)) Insert(e);
                for (var i = 0; i < Entries.Count; i++) if (Entries[i].Reply?.Id == e.Id && replies.TryGetValue(Entries[i].Id, out var old)) Entries[i] = Entries[i] with { Reply = old };
                Tell(Part.Thread);
            }
        }
        if (problem is not null) _hub.Say(problem);
    }

    public Task<J> Inspect(Entry e) => Api.Get($"{Base}/chat/messages/{(e.Code ?? e.Id).Enc()}");
    public Task<J> Edits(Entry e) => Api.Get($"{Base}/chat/messages/{(e.Code ?? e.Id).Enc()}/edits");

    /// <summary>A page of what is pinned, shared, or found in this chat.</summary>
    public async Task<(List<Entry> Items, string? Older)> Page(string what, string query = "", string? before = null)
    {
        var q = string.Join('&', new[] { query, before is null ? "" : $"before={before.Enc()}" }.Where(x => x.Length > 0));
        var j = await Api.Get($"{Base}/chat/{what}{(q.Length > 0 ? "?" + q : "")}");
        return (j.List("items", x => new Entry(x)), j.Said("older"));
    }

    // ---------- files, GIFs and voice notes ----------

    public void AttachGif(Gif g)
    {
        if (Attachments.Any(a => a.Gif is not null)) { _hub.Say("Send one GIF at a time."); return; }
        Attachments.Add(new Attachment { Kind = "gif", Url = g.Url, Preview = g.PreviewUrl, Name = g.Title.OrNull() ?? "GIF", Width = g.Width, Height = g.Height, Gif = g });
        SaveDraft();
        Tell(Part.Composer);
    }

    /// <summary>A sticker goes at once and by itself; what is in the composer stays there.</summary>
    public void Send(Sticker s)
    {
        var reply = Reply?.Id;
        if (!Go([Outgoing.New("", [new Attachment { Kind = "gif", Url = s.Url, Preview = s.Url, Name = s.Emoji.Length > 0 ? $"Sticker {s.Emoji}" : "Sticker", Sticker = s }], reply, null)])) return;
        CancelReply();
    }

    /// <summary>A file of this PC, to go with the next message: shown at once and sent to Beetle now.</summary>
    public void Attach(string file, string? name = null, string? mime = null)
    {
        name = name.OrNull() ?? Path.GetFileName(file);
        long size;
        try { size = new FileInfo(file).Length; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { _hub.Say($"{name} could not be read."); return; }
        var max = Repo.Features.MaxBytes;
        if (size > max) { _hub.Say($"{name} is too big to send ({Words.Bytes(max)} at most)."); return; }
        if (Attachments.Any(a => a.Local == file)) return;
        mime = mime.OrNull() ?? Mimes.Of(name);
        var kind = Mimes.Kind(mime);
        var at = kind is "image" or "gif" ? Mimes.Picture(file) : null;
        var a = new Attachment { Kind = kind, Name = name, Mime = mime, Size = size, Local = file, Width = at?.W, Height = at?.H };
        Attachments.Add(a);
        SaveDraft();
        Send(a);
        Tell(Part.Composer);
    }

    public void Detach(Attachment a)
    {
        if (a is { Ref: null, Local: { } l } && !Out.Any(o => o.Attachments.Any(x => x.Local == l)) && Uploads.Remove(l, out var u)) u.Stop.Cancel();
        Attachments.RemoveAll(x => x.Local is not null ? x.Local == a.Local : x.Equals(a) || (x.Url == a.Url && x.Ref == a.Ref));
        SaveDraft();
        Tell(Part.Composer);
    }

    /// <summary>Takes out all that was about to be sent with the message. What it answers is what <see cref="PutBack"/> brings again.</summary>
    public IReadOnlyList<Attachment> DetachAll()
    {
        var all = Attachments.ToList();
        foreach (var a in all) Detach(a);
        return all;
    }

    public void PutBack(IReadOnlyList<Attachment> all)
    {
        foreach (var a in all.Where(a => !Attachments.Contains(a)))
        {
            Attachments.Add(a);
            if (a.Ref is null) Send(a);
        }
        SaveDraft();
        Tell(Part.Composer);
    }

    public void Voice(string file, int ms, bool send)
    {
        var a = new Attachment { Kind = "audio", Name = "voice-note" + Path.GetExtension(file), Mime = Mimes.Of(file), Size = new FileInfo(file).Length, Voice = true, Duration = Math.Max(1, ms), Local = file };
        if (send && Go([Outgoing.New("", [a], Reply?.Id, Silicon ? Model : null)])) { CancelReply(); return; }
        Attachments.Add(a);
        SaveDraft();
        Send(a);
        Tell(Part.Composer);
    }

    private void Send(Attachment a)
    {
        if (!Mine || a.Local is not { } key || Uploads.ContainsKey(key) || !File.Exists(key)) return;
        var up = Uploads[key] = new Upload(a.Size ?? 0);
        up.Task = Going();
        async Task Going()
        {
            Attachment? got = null;
            ApiError? problem = null;
            try
            {
                var mime = a.Mime ?? "application/octet-stream";
                var about = a.Voice ? $"voice=1&duration={a.Duration}&" : "";
                if (mime.StartsWith("video/", StringComparison.Ordinal) && _hub.Mimes.Video is { } look && await look(key) is { } v) about = $"w={v.W}&h={v.H}{(v.Ms > 0 ? $"&duration={v.Ms}" : "")}&";
                await using var f = File.OpenRead(key);
                var r = await Api.Upload($"{Base}/chat/upload?{about}account={Owner!.AccountId.Enc()}", mime, a.Name.OrNull() ?? Path.GetFileName(key), f, up.Stop.Token, up.Told);
                if (!r["attachment"].IsObject) throw new ApiError(500, "bad_answer", "That file couldn’t be sent.");
                var x = new Attachment(r["attachment"]);
                got = x with { Local = key, Width = x.Width ?? a.Width, Height = x.Height ?? a.Height };
            }
            catch (OperationCanceledException) { return; }
            catch (ApiError e) { problem = e; }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { problem = new ApiError(400, "unreadable", $"{a.Name} could not be read."); }
            finally { if (Uploads.GetValueOrDefault(key) == up) Uploads.Remove(key); }
            if (!Mine || up.Stop.IsCancellationRequested) return;
            if (got is not null) Uploaded(key, got); else NotUploaded(key, problem!);
            Tell(Part.Composer | Part.Uploads | Part.Thread);
        }
    }

    private void Uploaded(string local, Attachment got)
    {
        var i = Attachments.FindIndex(a => a.Local == local);
        if (i >= 0) { Attachments[i] = got; SaveDraft(); }
        var ready = new List<string>();
        for (var o = 0; o < Out.Count; o++)
        {
            if (!Out[o].Attachments.Any(a => a.Local == local && a.Ref is null)) continue;
            Out[o] = Out[o] with { Attachments = Out[o].Attachments.Select(a => a.Local == local && a.Ref is null ? got : a).ToList() };
            if (Out[o] is { Ready: true, Failed: false }) ready.Add(Out[o].Nonce);
        }
        SaveOut();
        foreach (var n in ready) Deliver(n);
    }

    private void NotUploaded(string local, ApiError e)
    {
        if (Attachments.Any(a => a.Local == local && a.Ref is null)) { SetIssue("Draft saved only on this PC"); if (!e.Offline) _hub.Say("File kept on this PC. " + e.Saying); }
        var any = false;
        foreach (var o in Out.Where(o => !o.Failed && o.Attachments.Any(a => a.Local == local && a.Ref is null)).ToList()) { Mark(o.Nonce, e.Soft, !e.Soft); any = true; }
        if (!any) return;
        if (e.Soft) _hub.Outbox.Later(); else _hub.Say(e);
    }

    // ---------- the silicon ----------

    public async Task StopReply() { try { await Api.Post($"{Base}/chat/stop"); Live = null; Tell(Part.Live | Part.Header); } catch (ApiError e) { _hub.Say(e); } }

    public async Task Fresh()
    {
        try { await Api.Post($"{Base}/chat/fresh"); _hub.Say($"{Title} starts fresh. The messages stay here."); await Load(); } catch (ApiError e) { _hub.Say(e); }
    }

    /// <summary>The running silicon's own list of models, else the ones it was set up with.</summary>
    public (List<string> Names, string? Default) Models()
    {
        if (Spec is not { } s) return ([], null);
        var live = s.State == "running" ? s.Raw["status"]["models"].Fields : new Dictionary<string, J>();
        var set = s.Models.Select(m => m.Name).ToList();
        if (live.Count > 0) set = [.. set.Where(n => n != "default" && live.ContainsKey(n)), .. live.Keys.Where(k => k != "default" && !set.Contains(k)).Order(StringComparer.Ordinal)];
        string? def = null;
        if (live.TryGetValue("default", out var d)) def = set.FirstOrDefault(n => live.TryGetValue(n, out var v) && v.Equals(d));
        def ??= s.DefaultModel is { } x && set.Contains(x) ? x : set.FirstOrDefault();
        return (set, def);
    }

    // ---------- a chat that listed itself ----------

    public async Task Keep()
    {
        if (Repo.RequestOf(Cid) is { } inv) { var a = Repo.Answer(inv, true); Tell(Part.Header); await a; Tell(Part.Header); return; }
        await KeepIt();
    }
    private async Task KeepIt() { if (Item is { Request: true } it) { Item = it with { Request = false }; Tell(Part.Header); if (!await Repo.Keep(it)) { Item = it; Tell(Part.Header); } } }
    public async Task RemoveChat()
    {
        if (Repo.RequestOf(Cid) is { } inv) { Gone = true; Tell(Part.Header); await Repo.Answer(inv, false); return; }
        await RemoveIt();
    }
    private async Task RemoveIt() { Gone = true; Tell(Part.Header); if (!await Repo.Remove(Key)) { Gone = false; Tell(Part.Header); } }

    // ---------- "/" and "@" ----------

    public List<Command> Commands()
    {
        var o = new List<Command>();
        var talk = Problem is null || Entries.Count > 0;
        var own = Silicon && !Guest;
        if (own) o.Add(new("new-session", "note-pencil", "Start fresh, keep messages"));
        o.Add(new("call", "phone", "Start a call"));
        if (Silicon && Live is not null) o.Add(new("stop", "stop", "Stop the reply"));
        if (own && Models().Names.Count > 1) o.Add(new("model", "brain", "Change the model"));
        if (Repo.Features.Gifs && talk) o.Add(new("gif", "gif", "Add a GIF"));
        if (Repo.Features.Stickers && talk) o.Add(new("sticker", "sticker", "Send a sticker"));
        o.Add(new("emoji", "smiley", "Pick an emoji"));
        if (talk) o.Add(new("attach", "paperclip", "Attach files"));
        if (talk && !Guest && Repo.Features.Briefcase) o.Add(new("briefcase", "briefcase", "Attach from Briefcase"));
        if (talk) o.Add(new("voice", "microphone", "Record a voice note"));
        if (talk) o.Add(new("camera", "camera", "Take a photo"));
        if (Repo.Features.Pins) o.Add(new("pinned", "push-pin", "Pinned messages"));
        if (Repo.Features.Shared) o.Add(new("shared", "files", "Shared files, links and audio"));
        if (Repo.Features.Search) o.Add(new("search", "magnifying-glass", "Search this chat"));
        if (own) o.Add(new("settings", "gear-six", "Open settings"));
        if (MayLetIn) o.Add(new("share", "user-plus", "Share this silicon"));
        if (!Silicon || Cid is not null) o.Add(new("info", "info", "About this chat"));
        return o;
    }

    private async void Suggest()
    {
        _looking?.Cancel();
        var t = _plain ? ChatWords.Typed(Input, Caret) : null;
        // A list closed with Esc stays so until its word is left.
        if (t is null) _shut = null;
        // A message being edited is never a command: Send saves its words.
        if (t is not { } w || (w.Mark == '/' && Editing is not null) || (w.Mark, w.At) == _shut) { Offer([]); return; }
        var q = w.Word.ToLowerInvariant();
        if (w.Mark == ':')
        {
            void Fits() => Offer([.. Emojis.For(q, Repo.OwnEmoji).Select(x => new Suggestion("emoji", x.Emoji.Emoji, $":{x.Name}:", Image: x.Emoji.Image))]);
            Fits();
            var still = _looking = new CancellationTokenSource();
            if (Repo.ReadOwnEmoji() is { IsCompleted: false } own) { await own; if (!still.IsCancellationRequested) Fits(); }
            return;
        }
        if (w.Mark == '/')
        {
            var all = Commands();
            var first = all.Where(c => c.Name.StartsWith(q, StringComparison.Ordinal)).ToList();
            Offer([.. first.Concat(all.Except(first).Where(c => c.Name.Split('-').Any(p => p.StartsWith(q, StringComparison.Ordinal)))).Select(c => new Suggestion("command", c.Name, "/" + c.Name, c.Hint, c.Icon))]);
            return;
        }
        Offer(Mentions(q));
        var look = _looking = new CancellationTokenSource();
        try { await Task.Delay(180, look.Token); } catch (OperationCanceledException) { return; }
        var found = await Repo.Mentions(q[(q.IndexOf(':') + 1)..]);
        if (look.IsCancellationRequested) return;
        _found = found;
        Offer(Mentions(q));
    }

    private void Offer(List<Suggestion> list) { if (Suggestions.SequenceEqual(list)) return; Suggestions = list; Tell(Part.Suggestions); }

    /// <summary>Everyone "@" can name: this chat's people first, then anyone in the chat list, then who Beetle finds; in an organization its own people and silicons before others.</summary>
    private List<Suggestion> Mentions(string q)
    {
        var pool = new Dictionary<string, Who>();
        foreach (var w in (Info?.Members ?? []).Where(w => !w.Me && !w.Deleted)) pool.TryAdd(w.Id, w);
        if (Silicon) pool[Who.Id] = Who;
        var rest = Repo.Items.Where(i => i is { IsGroup: false, AccountId: not null }).Select(i => i.Who with { Id = i.AccountId! }).Concat(_found);
        foreach (var w in Repo.Me?.Org is { } org ? rest.OrderByDescending(w => org.Has(w.Id)) : rest) pool.TryAdd(w.Id, w);
        pool.Remove(Repo.MyId ?? "");
        return pool.Values.Where(w => q.Length == 0 || w.Id.Contains(q, StringComparison.OrdinalIgnoreCase) || w.Label.Split(' ').Any(p => p.StartsWith(q, StringComparison.OrdinalIgnoreCase)))
            .Take(8).Select(w => new Suggestion("mention", w.Id, w.Label, w.Id, null, w)).ToList();
    }

    public void Pick(Suggestion s)
    {
        Suggestions = [];
        if (s.Kind == "command")
        {
            var cmd = Commands().FirstOrDefault(c => c.Name == s.Id);
            SetInput("");
            SaveDraft();
            Tell(Part.Suggestions);
            if (cmd is not null) Ran?.Invoke(cmd, "");
            return;
        }
        if (s.Kind == "emoji")
        {
            // With a space after it: the one that is there already, or a new one.
            if (ChatWords.Typed(Input, Caret) is { Mark: ':' } c && Input[Math.Clamp(Caret, 0, Input.Length)..] is var rest) SetInput($"{Input[..c.At]}{s.Id} {(rest.StartsWith(' ') ? rest[1..] : rest)}", c.At + s.Id.Length + 1);
        }
        else if (ChatWords.Typed(Input, Caret) is { Mark: '@' } t) SetInput($"{Input[..t.At]}@{s.Id} {Input[Math.Clamp(Caret, 0, Input.Length)..].TrimStart(' ')}", t.At + s.Id.Length + 2);
        SaveDraft();
        Tell(Part.Suggestions);
    }

    public void CloseSuggestions() { _looking?.Cancel(); _shut = ChatWords.Typed(Input, Caret) is { } t ? (t.Mark, t.At) : null; Offer([]); }

    /// <summary>Who an id is, as this carbon knows them: for a mention, a pin, a sender.</summary>
    public Who? Known(string id) =>
        Info?.Members.FirstOrDefault(m => m.Id == id) ?? (Silicon && Who.Id == id ? Who : null) ?? Repo.Items.FirstOrDefault(i => i.AccountId == id && !i.IsGroup)?.Who
        ?? _found.FirstOrDefault(w => w.Id == id) ?? (Repo.Me?.Account is { } a && a.Id == id ? a.Who : null);

    public string Shown(Entry e) => ChatWords.WithNames(e.Text, Named);
    /// <summary>What a mention says: the name of someone saved or of a silicon of the carbon's, else null and the id stands.</summary>
    public string? Named(string id) => !Repo.KnowsNames ? Known(id)?.Label : Repo.NameOf(id) ?? (id == Repo.MyId ? Repo.Me?.Account?.Who.Label : Silicon && Who.Id == id ? Title : null);
}

/// <summary>Messages written with no connection wait on this PC and go by themselves once it is online again.</summary>
public sealed class Outbox(Hub hub)
{
    private CancellationTokenSource? _again;
    private Task<bool>? _flushing;
    private int _tries;

    public bool Waiting => hub.Drafts.OutboxKeys().Any(k => hub.Drafts.Outbox(k).Any(o => o.Waiting));

    /// <summary>Beetle was started: what was on its way when it was last closed waits like the rest, and all of it goes now. Beetle knows each by its nonce, so none arrives twice.</summary>
    public void Start()
    {
        foreach (var key in hub.Drafts.OutboxKeys())
        {
            foreach (var o in hub.Drafts.Outbox(key).Where(o => !o.Waiting && !o.Failed)) hub.Drafts.Update(key, o.Nonce, x => x with { Waiting = true });
            hub.Chats.Known(key)?.OutChanged();
        }
        Online();
    }

    /// <summary>The PC is online again: what waits goes now.</summary>
    public void Online() { _tries = 0; Later(); hub.Chats.ResumeDrafts(); }

    public async void Later()
    {
        if (hub.Session.Current is null || !Waiting) return;
        _again?.Cancel();
        var mine = _again = new CancellationTokenSource();
        while (!mine.IsCancellationRequested)
        {
            if (!await Flush()) { _tries = 0; return; }
            _tries++;
            try { await Task.Delay(Backoff(_tries), mine.Token); } catch (OperationCanceledException) { return; }
        }
    }

    public static TimeSpan Backoff(int tries) => TimeSpan.FromSeconds(Math.Min(300, 15 * Math.Pow(2, Math.Min(tries, 6) - 1)));

    /// <summary>Tries each waiting message once. True when something still waits.</summary>
    public Task<bool> Flush() => _flushing is { IsCompleted: false } f ? f : _flushing = Once();

    private async Task<bool> Once()
    {
        if (hub.Session.Current is not { } owner) return false;
        var again = false;
        foreach (var key in hub.Drafts.OutboxKeys())
        {
            foreach (var o in hub.Drafts.Outbox(key).Where(o => o.Waiting))
            {
                if (!owner.Same(hub.Session.Current)) return false;
                // An open chat, or one with files that never reached Beetle: the chat itself sends it.
                if (!o.Ready || hub.Chats.Known(key)?.Visible == true) { if (await hub.Chats.Of(key).Resend(o.Nonce)) again = true; continue; }
                if (await Post(key, o, owner) == false) again = true;
            }
        }
        return again;
    }

    /// <summary>True: Beetle has it. False: it waits. Null: Beetle refused it.</summary>
    private async Task<bool?> Post(string key, Outgoing o, SignIn owner)
    {
        try
        {
            await hub.Api.Post($"{Chat.PathOf(key)}/chat?account={owner.AccountId.Enc()}", o.Body);
            if (owner.Same(hub.Session.Current)) { hub.Drafts.Update(key, o.Nonce, _ => null); hub.Chats.Known(key)?.OutChanged(); }
            return true;
        }
        catch (ApiError e)
        {
            if (!owner.Same(hub.Session.Current)) return null;
            hub.Drafts.Update(key, o.Nonce, x => x with { Waiting = e.Soft, Failed = !e.Soft });
            hub.Chats.Known(key)?.OutChanged();
            return e.Soft ? false : null;
        }
    }

    /// <summary>Sends text to a chat from outside its page (a notification's reply, the ask window). True once Beetle has it.</summary>
    public async Task<bool> Send(string key, string text, string? replyTo = null)
    {
        text = text.Trim();
        if (text.Length is 0 or > Chat.MaxText || hub.Session.Current is not { } owner) return false;
        var o = Outgoing.New(text, null, replyTo);
        if (!hub.Drafts.Add(key, o)) return false;
        hub.Chats.Known(key)?.OutChanged();
        for (var tries = 1; ; tries++)
        {
            var r = await Post(key, o, owner);
            if (r == true) { hub.Repo.Wrote(key); return true; }
            if (r is null) return false;
            if (tries >= 3) { Later(); return false; }
            await Task.Delay(1000 * tries);
        }
    }
}
