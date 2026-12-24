namespace Beetle.Core;

/// <summary>The app's parts, made once. Everything here lives on one thread (the window's).</summary>
public sealed class Hub : IDisposable
{
    public Places Places { get; }
    public ISeal Seal { get; }
    public SessionStore Session { get; }
    public Prefs Prefs { get; }
    public Api Api { get; }
    public Drafts Drafts { get; }
    public Repo Repo { get; }
    public Chats Chats { get; }
    public Outbox Outbox { get; }
    public Mimes Mimes { get; } = new();

    /// <summary>A line for the carbon that comes up for a moment.</summary>
    public event Action<string>? Said;
    /// <summary>Whether Beetle's window is in front now.</summary>
    public bool Foreground { get; set; }

    public Hub(Places places, ISeal seal, string server, string version = "dev", HttpMessageHandler? handler = null)
    {
        Places = places;
        Seal = seal;
        Session = new SessionStore(places, seal);
        Prefs = new Prefs(places);
        Api = new Api(Session, server, version, handler);
        Drafts = new Drafts(places, Session);
        Repo = new Repo(this);
        Chats = new Chats(this);
        Outbox = new Outbox(this);
    }

    public void Say(string text) => Said?.Invoke(text);
    public void Say(Exception e) { if (e is not OperationCanceledException) Said?.Invoke(Saying.Of(e)); }

    public void Dispose() { Repo.StopFeed(); Chats.ForgetAll(); Api.Dispose(); }
}

public enum Filter { All, Requests, Unread, Groups, Silicons, Carbons }

/// <summary>
/// Everything the app shows that is not one chat: who is signed in, their list of chats, what waits
/// for their answer, their Home, and Beetle's live feed (server/feed.js).
/// </summary>
public sealed class Repo(Hub hub)
{
    private Api Api => hub.Api;
    private readonly Dictionary<string, string> _pendingPreviews = [];
    private int _railRead, _railRevision;
    private CancellationTokenSource? _feed;
    private string? _onScreenCid;

    public Me? Me { get; private set; }
    public IReadOnlyList<RailItem> Items { get; private set; } = [];
    public IReadOnlyList<RailItem> Hidden { get; private set; } = [];
    public bool Loaded { get; private set; }
    public string? Problem { get; private set; }
    public IReadOnlyList<Invitation> Invitations { get; private set; } = [];
    public HomeView? Home { get; private set; }
    public Features Features { get; private set; } = Features.None;
    public IReadOnlyList<SiliconSpec> Silicons { get; private set; } = [];
    public bool Connected { get; private set; }
    /// <summary>This app's name for its feed, by which Beetle knows which chat is on screen.</summary>
    public string Tab { get; } = "win-" + Guid.NewGuid().ToString("N")[..8];
    public string? Focused { get; private set; }

    public bool SignedIn => hub.Session.Current is not null;
    public string? MyId => Me?.Account?.Id ?? hub.Session.Current?.AccountId.OrNull();

    public event Action? RailChanged;
    public event Action? InvitationsChanged;
    public event Action? HomeChanged;
    public event Action? MeChanged;
    public event Action<string>? SiliconChanged;
    /// <summary>Every event of the feed, for whoever wants it (an open chat, calls, notifications).</summary>
    public event Action<J>? Fed;
    public event Action? SignedOut;

    /// <summary>What was known last time shows at once; Beetle's answer replaces it a moment later.</summary>
    public void Restore()
    {
        if (!SignedIn) return;
        if (hub.Prefs["me"] is { IsObject: true } m) Me = new Me(m);
        if (hub.Prefs["features"] is { IsObject: true } f) Features = new Features(f);
        if (hub.Prefs["rail"] is { IsObject: true } r)
        {
            var rail = new Rail(r);
            Items = rail.Items.Select(hub.Drafts.Restored).ToList();
            Hidden = rail.Hidden;
        }
    }

    // ---------- signing in and out ----------

    /// <summary>Takes the one-time code Beetle handed back after Silicon Accounts, with this PC's secret half.</summary>
    public async Task Redeem(string server, string code, string verifier)
    {
        var r = await Api.Post("/api/auth/app/redeem", J.Obj(("code", code), ("verifier", verifier)));
        if (r.Said("sid") is not { } sid) throw new ApiError(500, "bad_answer", "Beetle didn’t finish the sign-in.", "Try again.");
        hub.Session.Save(new SignIn(server, sid, r["account"].S("id")));
        await Load();
    }

    public async Task SignOut()
    {
        try { await Api.Delete($"/api/phone/devices/{hub.Prefs.DeviceId.Enc()}"); } catch (ApiError) { }
        try { await Api.Post("/api/auth/logout"); } catch (ApiError) { }
        hub.Drafts.Clear();
        Forget();
    }

    /// <summary>Forgets everything of the sign-in on this PC (it ended, or the carbon signed out).</summary>
    public void Forget()
    {
        StopFeed();
        hub.Session.Clear();
        hub.Prefs.ClearForSignOut();
        hub.Chats.ForgetAll();
        Me = null; _railRead++; Items = []; Hidden = []; _pendingPreviews.Clear(); Loaded = false; Problem = null;
        Invitations = []; Home = null; Silicons = []; Features = Features.None; Focused = null; _onScreenCid = null;
        SignedOut?.Invoke();
    }

    // ---------- reading ----------

    /// <summary>Reads everything the app opens on. False when Beetle could not be reached or the sign-in is over.</summary>
    public async Task<bool> Load()
    {
        J j;
        try { j = await Api.Get("/api/me"); }
        catch (ApiError e) { Problem = e.Saying; RailChanged?.Invoke(); return false; }
        var me = new Me(j);
        if (me.Account is null) { if (SignedIn) Forget(); return false; }
        Me = me;
        hub.Prefs["me"] = j;
        MeChanged?.Invoke();
        await Task.WhenAll(LoadRail(), LoadInvitations(), LoadSilicons(), LoadFeatures(), me.Member ? LoadHome() : Task.CompletedTask);
        return true;
    }

    private async Task LoadFeatures()
    {
        try { var f = await Api.Get("/api/chat/features"); Features = new Features(f); hub.Prefs["features"] = f; MeChanged?.Invoke(); } catch (ApiError) { }
    }

    public async Task LoadRail()
    {
        if (hub.Session.Current is not { } owner) return;
        var read = ++_railRead;
        try
        {
            var version = _railRevision;
            var j = await Api.Get("/api/rail");
            // News of the feed overtook this answer: asked once more, so both are in it.
            if (read == _railRead && version != _railRevision) { version = _railRevision; j = await Api.Get("/api/rail"); }
            if (owner != hub.Session.Current || read != _railRead || (version != _railRevision && Loaded)) return;
            var r = new Rail(j);
            if (r.Stale)
            {
                var was = Items.Concat(Hidden).GroupBy(i => i.Key).ToDictionary(g => g.Key, g => g.First());
                Items = Sorted(r.Items.Select(i => i.KeepingPreview(was.GetValueOrDefault(i.Key))));
                Hidden = r.Hidden.Select(i => i.KeepingPreview(was.GetValueOrDefault(i.Key))).ToList();
            }
            else
            {
                Items = r.Items;
                Hidden = r.Hidden;
                hub.Prefs["rail"] = J.Obj(("dm", r.Dm), ("items", WithoutDrafts(j["items"])), ("hidden", WithoutDrafts(j["hidden"])));
                hub.Chats.RefreshDrafts(Items.Concat(Hidden));
            }
            Loaded = true;
            Problem = null;
        }
        catch (ApiError e)
        {
            // Never blank a list on a failed read: what was there stays.
            if (read != _railRead) return;
            Loaded = true;
            Problem = e.Saying;
        }
        RailChanged?.Invoke();
    }

    private static J WithoutDrafts(J rows) => J.Arr(rows.Items.Select(i => i.With("draftPreview", null).With("draftVersion", null)));
    private static List<RailItem> Sorted(IEnumerable<RailItem> items) { var l = items.ToList(); return l.OrderBy(x => x, Comparer<RailItem>.Create(RailItem.Compare)).ToList(); }

    public async Task LoadInvitations()
    {
        try { Invitations = (await Api.Get("/api/inbox")).List("invitations", x => new Invitation(x)); InvitationsChanged?.Invoke(); } catch (ApiError) { }
    }

    public async Task<HomeView?> LoadHome()
    {
        try { Home = new HomeView(await Api.Get("/api/home")); HomeChanged?.Invoke(); return Home; } catch (ApiError) { return null; }
    }

    public async Task LoadSilicons()
    {
        try { Silicons = (await Api.Get("/api/silicons")).List("items", x => new SiliconSpec(x)); HomeChanged?.Invoke(); } catch (ApiError) { }
    }

    public RailItem? Item(string key) => Items.FirstOrDefault(i => i.Key == key) ?? Hidden.FirstOrDefault(i => i.Key == key);
    public SiliconSpec? Silicon(string handle) => Silicons.FirstOrDefault(s => s.Handle == handle);

    public void Took(SiliconSpec s)
    {
        if (s.Handle.Length == 0) return;
        Silicons = Silicons.Any(x => x.Handle == s.Handle) ? Silicons.Select(x => x.Handle == s.Handle ? s : x).ToList() : [.. Silicons, s];
        SiliconChanged?.Invoke(s.Handle);
        HomeChanged?.Invoke();
    }

    // ---------- the list: filters and search ----------

    /// <summary>The list as the carbon asked to see it. Several filters show a chat that fits any of them.</summary>
    public static List<RailItem> Shown(IEnumerable<RailItem> items, IReadOnlySet<Filter> filters, string search)
    {
        var words = search.Trim().ToLowerInvariant();
        bool Fits(RailItem i) => filters.Count == 0 || filters.Contains(Filter.All) || filters.Any(f => f switch
        {
            Filter.Requests => i.Asks,
            Filter.Unread => i.Unread > 0,
            Filter.Groups => i.IsGroup,
            Filter.Silicons => i.IsSilicon,
            Filter.Carbons => i is { IsSilicon: false, IsGroup: false },
            _ => true,
        });
        return items.Where(i => Fits(i) && (words.Length == 0 || $"{i.Title} {i.AccountId} {i.Last?.Text}".ToLowerInvariant().Contains(words))).ToList();
    }

    public string? DraftPreview(RailItem item) => _pendingPreviews.TryGetValue(item.Key, out var local) ? local.OrNull() : item.DraftPreview;

    /// <summary>A change made here wins over the list until Beetle has it.</summary>
    public void DraftChanged(string key, DraftState s)
    {
        if (s.PendingPreview is { } p) { _pendingPreviews[key] = p; RailChanged?.Invoke(); return; }
        _pendingPreviews.Remove(key);
        Change(key, i => i with { DraftPreview = s.Draft?.Preview, DraftVersion = s.Version });
    }

    public int Unread => Items.Where(i => !i.Muted).Sum(i => i.Unread) + Invitations.Count;

    private void Change(string key, Func<RailItem, RailItem> how)
    {
        _railRevision++;
        Items = Items.Select(i => i.Key == key ? how(i) : i).ToList();
        Hidden = Hidden.Select(i => i.Key == key ? how(i) : i).ToList();
        RailChanged?.Invoke();
    }

    private void Upsert(RailItem item)
    {
        _railRevision++;
        Items = Sorted([.. Items.Where(i => i.Key != item.Key), item]);
        RailChanged?.Invoke();
    }

    private void Gone(string key) { _railRevision++; Items = Items.Where(i => i.Key != key).ToList(); RailChanged?.Invoke(); }

    // ---------- the live feed ----------

    public void StartFeed()
    {
        if (_feed is not null || hub.Session.Current is not { } owner) return;
        var stop = _feed = new CancellationTokenSource();
        _ = Follow();
        async Task Follow()
        {
            var dropped = false;
            try
            {
                await foreach (var ev in Api.Stream($"/api/feed?tab={Tab}", stop.Token))
                {
                    if (stop.IsCancellationRequested || owner != hub.Session.Current) return;
                    if (ev.Type == Api.Dropped) { dropped = true; Connected = false; RailChanged?.Invoke(); continue; }
                    if (ev.Type == Api.Opened)
                    {
                        Connected = true;
                        if (dropped) { hub.Chats.ResumeDrafts(); hub.Outbox.Later(); }
                        dropped = false;
                        await FocusNow(_onScreenCid);
                    }
                    OnFeed(ev);
                }
            }
            catch (OperationCanceledException) { }
        }
    }

    public void StopFeed() { _feed?.Cancel(); _feed = null; Connected = false; }

    /// <summary>One event of the feed. (Open to tests, which have no server to say it.)</summary>
    public void OnFeed(J ev)
    {
        switch (ev.Type)
        {
            case "hello":
                _ = LoadRail();
                _ = LoadInvitations();
                break;
            case "rail" when ev["item"].IsObject:
                var next = new RailItem(ev["item"]);
                Upsert(ev.B("stale") ? next.KeepingPreview(Item(next.Key)) : next);
                if (!ev.B("stale")) hub.Chats.RefreshDrafts([next]);
                break;
            case "rail.gone" when ev.So("key") is { } k: Gone(k); break;
            case "rail.hidden":
                _railRevision++;
                Hidden = ev.List("items", x => new RailItem(x));
                RailChanged?.Invoke();
                break;
            case "invitations" when ev["items"].IsArray:
                Invitations = ev.List("items", x => new Invitation(x));
                InvitationsChanged?.Invoke();
                break;
            case "status" when ev.So("handle") is { } h:
                Change($"s:{h}", i => i with { State = ev["status"].So("state") });
                if (Silicon(h) is { } s) Took(new SiliconSpec(s.Raw.Merge(J.Obj(("status", ev["status"])))));
                break;
            case "message" when ev.So("key") is { } key && ev["entry"].IsObject:
                // The list's own item arrives as `rail` too; until then the newest line moves the chat up.
                var e = new Entry(ev["entry"]);
                if (e.Bubbly && !e.Changed && Items.FirstOrDefault(i => i.Key == key) is { } it && string.CompareOrdinal(e.At ?? "", it.Last?.At ?? "") >= 0)
                    Upsert(it with
                    {
                        Unread = e.Mine || (key == Focused && hub.Foreground) ? it.Unread : it.Unread + 1,
                        Last = new Last(e.Text.IsBlank() ? e.Label : e.Text, e.At, e.From, e.Mine), At = e.At ?? it.At,
                    });
                break;
        }
        Fed?.Invoke(ev);
    }

    /// <summary>Which chat is on screen: Beetle marks what arrives there read, and nothing notifies for it.</summary>
    public void Focus(string? key, string? cid)
    {
        Focused = key;
        _onScreenCid = cid;
        if (key is not null) ReadHere(key);
        _ = FocusNow(cid);
    }

    private async Task FocusNow(string? cid) { try { await Api.Post($"/api/feed/{Tab}/focus", J.Obj(("cid", cid ?? J.Null))); } catch (ApiError) { } }

    public void ReadHere(string key) { if (Items.Any(i => i.Key == key && i.Unread != 0)) Change(key, i => i with { Unread = 0 }); }

    // ---------- what is done to a chat of the list: shown at once, put back if Beetle would not ----------

    private async Task Optimistic(string key, Func<RailItem, RailItem> how, Func<Task> ask, bool reread = true)
    {
        var was = Item(key);
        Change(key, how);
        if (reread) Items = Sorted(Items);
        RailChanged?.Invoke();
        try { await ask(); if (reread) await LoadRail(); }
        catch (Exception e) when (e is ApiError)
        {
            if (was is not null) Change(key, _ => was);
            Items = Sorted(Items);
            RailChanged?.Invoke();
            hub.Say(e);
        }
    }

    public Task Pin(RailItem item, bool on) => Optimistic(item.Key,
        i => i with { Pin = on ? (Items.Max(x => x.Pin) ?? 0) + 1 : null }, () => Api.Put($"/api/rail/{item.Key.Enc()}/pin", J.Obj(("pinned", on))));

    /// <summary>A pinned chat put where another one is.</summary>
    public Task PinAt(RailItem item, RailItem target)
    {
        var list = Items.ToList();
        int from = list.FindIndex(i => i.Key == item.Key), to = list.FindIndex(i => i.Key == target.Key);
        if (from < 0 || to < 0 || from == to) return Task.CompletedTask;
        var moved = list[from];
        list.RemoveAt(from);
        list.Insert(to, moved);
        var n = 0;
        Items = list.Select(i => i.Pin is not null ? i with { Pin = ++n } : i).ToList();
        return Optimistic(item.Key, i => i, () => Api.Put($"/api/rail/{item.Key.Enc()}/pin", J.Obj(("pinned", true), ("target", target.Key))));
    }

    public Task Mute(RailItem item, bool on) => Optimistic(item.Key, i => i with { Muted = on }, () => Api.Put($"/api/rail/{item.Key.Enc()}/mute", J.Obj(("muted", on))), false);
    public bool Muted(string key) => Item(key)?.Muted == true || Hidden.Any(i => i.Key == key);

    public async Task Hide(RailItem item, bool on)
    {
        var (items, hidden) = (Items, Hidden);
        Items = on ? Items.Where(i => i.Key != item.Key).ToList() : Sorted([.. Items, item]);
        Hidden = on ? [.. Hidden, item] : Hidden.Where(i => i.Key != item.Key).ToList();
        _railRevision++;
        RailChanged?.Invoke();
        try { await Api.Put($"/api/rail/{item.Key.Enc()}/hidden", J.Obj(("hidden", on))); await LoadRail(); }
        catch (ApiError e) { (Items, Hidden) = (items, hidden); RailChanged?.Invoke(); hub.Say(e); }
    }

    public async Task<bool> Remove(string key)
    {
        var was = Item(key);
        Gone(key);
        try { await Api.Delete($"/api/rail/{key.Enc()}", J.Obj()); return true; }
        catch (ApiError e) { if (was is not null) Upsert(was); hub.Say(e); return false; }
    }

    /// <summary>"Continue chat": kept at once, asked for again if Beetle would not.</summary>
    public async Task<bool> Keep(RailItem item)
    {
        if (item.Cid is null) return false;
        Change(item.Key, i => i with { Request = false });
        try
        {
            var r = await Api.Post("/api/rail", J.Obj(("cid", item.Cid)));
            var got = r.S("key") == item.Key ? r : r["item"].S("key") == item.Key ? r["item"] : null;
            if (got is not null) Upsert(new RailItem(got) with { Request = false });
            return true;
        }
        catch (ApiError e) { Change(item.Key, i => i with { Request = true }); hub.Say(e); return false; }
    }

    /// <summary>A message went out in this chat: writing in a chat that listed itself keeps it.</summary>
    public void Wrote(string key) { if (Item(key)?.Request == true) Change(key, i => i with { Request = false }); }

    /// <summary>An invitation answered: it leaves the list at once; Beetle's refusal puts it back.</summary>
    public async Task<string?> Answer(Invitation inv, bool accept)
    {
        var was = Invitations;
        Invitations = Invitations.Where(i => i.Key != inv.Key).ToList();
        InvitationsChanged?.Invoke();
        try
        {
            var r = await Api.Post($"/api/chat-invitations/{inv.Kind}/{inv.Id.Enc()}/{(accept ? "accept" : "decline")}");
            await LoadRail();
            return r["chat"].So("id") is { } id ? $"c:{id}" : null;
        }
        catch (ApiError e) { Invitations = was; InvitationsChanged?.Invoke(); hub.Say(e); return null; }
    }

    // ---------- people ----------

    /// <summary>Whom "@" can name: the contract's route when this Beetle has it, else the search every Beetle has.</summary>
    public async Task<List<Who>> Mentions(string q)
    {
        if (!_noMentions)
        {
            try { return (await Api.Get($"/api/people/mentions?q={q.Enc()}")).List("items", x => new Who(x)); }
            catch (ApiError e) when (e.Status == 404) { _noMentions = true; }
            catch (ApiError) { return []; }
        }
        if (!Features.People) return [];
        try { return (await Api.Get($"/api/people/search?q={q.Enc()}")).List("items", x => new Who(x)); } catch (ApiError) { return []; }
    }
    private bool _noMentions;

    public async Task<List<Who>> Search(string q, string? kind = null) =>
        (await Api.Get($"/api/people/search?q={q.Enc()}{(kind is null ? "" : $"&kind={kind}")}")).List("items", x => new Who(x));

    public async Task<string> StartChat(IEnumerable<string> members, string? title)
    {
        var made = await Api.Post("/api/chats", J.Obj(("members", J.Texts(members)), ("title", title.OrNull())));
        await LoadRail();
        return $"c:{made.S("id")}";
    }
}
