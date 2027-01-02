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
    /// <summary>What the sign-in may use of the carbon's other apps, and where a link leads.</summary>
    public Access Access { get; }
    public Openings Openings { get; }
    /// <summary>The silicons that silicons ask this carbon for.</summary>
    public SiliconAsks Asks { get; }
    /// <summary>What the pages about the organization of this account are drawn from.</summary>
    public Org.OrgData Org { get; }

    /// <summary>A line for the carbon that comes up for a moment.</summary>
    public event Action<string>? Said;
    /// <summary>Whether Beetle's window is in front now.</summary>
    public bool Foreground { get; set; }
    /// <summary>Something lies over the chat in it: Settings, a question, a page that fills the window. What comes for it then isn't read.</summary>
    public bool Covered { get; set; }
    /// <summary>What this computer knows of who is in front of it.</summary>
    public IDesk Desk { get; set; } = new AnyDesk();
    /// <summary>Who is here, what there is to tell them of, and how loudly.</summary>
    public Attention Attention { get; }
    /// <summary>Its mute and its quiet hours, which hold on all its devices.</summary>
    public Loudness Loudness { get; }

    /// <summary>Whether it may be counted how this account uses Beetle, and what is.</summary>
    public Measure Measure { get; }

    /// <summary>What Beetle wears today.</summary>
    public Today Today { get; }

    /// <summary>What has to be settled before Beetle opens, and whom they blocked.</summary>
    public Trust Trust { get; }

    /// <summary>All that are signed in on this PC, this one among them. Null: it stands alone.</summary>
    public Accounts? Accounts { get; }

    public Hub(Places places, ISeal seal, string server, string version = "dev", HttpMessageHandler? handler = null, Func<DateTimeOffset>? clock = null)
        : this(places, seal, new SessionStore(places, seal), new Prefs(places), server, version, handler, clock, null) { }

    internal Hub(Places places, ISeal seal, SessionStore session, Prefs prefs, string server, string version, HttpMessageHandler? handler, Func<DateTimeOffset>? clock, Accounts? accounts)
    {
        Places = places;
        Seal = seal;
        Accounts = accounts;
        Session = session;
        Prefs = prefs;
        Api = new Api(Session, server, version, handler) { Beside = accounts is null ? null : () => accounts.SignIns.All, Age = () => prefs[Trust.Kept].Text };
        Drafts = new Drafts(places, Session);
        Attention = new Attention(this, clock);
        Loudness = new Loudness(this);
        Measure = new Measure(this, clock);
        Today = new Today(this, clock);
        Repo = new Repo(this);
        Chats = new Chats(this);
        Outbox = new Outbox(this);
        Access = new Access(this);
        Openings = new Openings(this);
        Asks = new SiliconAsks(this);
        Org = new Org.OrgData(this);
        Trust = new Trust(this);
        Repo.Fed += Asks.Heard;
        Repo.SignedOut += Asks.Forget;
        Repo.SignedOut += Loudness.Forget;
        Repo.SignedOut += Today.Forget;
        // The sign-in ended elsewhere. It is said on any thread, and of the one that was in use then: what they saw goes from this PC at once.
        var home = SynchronizationContext.Current;
        Api.SignedOut += () =>
        {
            var ended = Session.Current;
            // (Turned away, it is over already: they read why, and then it goes.)
            void Go() { if (ended is null || !ended.Is(Session.Current) || Trust.Out) return; if (accounts is null) Repo.Forget(); else accounts.Refused(this); }
            if (home is null) Go(); else home.Post(_ => Go(), null);
        };
        Api.Stands += feed =>
        {
            var said = Session.Current;
            void Go() { if (said is not null && said.Is(Session.Current)) Repo.Stopped(feed); }
            if (home is null) Go(); else home.Post(_ => Go(), null);
        };
        Api.Blocked += app =>
        {
            var said = Session.Current;
            void Go() { if (said is not null && said.Is(Session.Current)) Repo.Blocks(app); }
            if (home is null) Go(); else home.Post(_ => Go(), null);
        };
    }

    public void Say(string text) => Said?.Invoke(text);
    public void Say(Exception e) { if (e is not OperationCanceledException) Said?.Invoke(Saying.Of(e)); }

    public void Dispose() { Repo.StopFeed(); Attention.Forget(); Chats.ForgetAll(); Api.Dispose(); }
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
    public string Tab { get; } = hub.Accounts?.Tab ?? "win-" + Guid.NewGuid().ToString("N")[..8];
    public string? Focused { get; private set; }

    public bool SignedIn => hub.Session.Current is not null;
    public string? MyId => Me?.Account?.Id ?? hub.Session.Current?.AccountId.OrNull();

    public event Action? RailChanged;
    public event Action? InvitationsChanged;
    public event Action? HomeChanged;
    public event Action? MeChanged;
    public event Action<string>? SiliconChanged;
    /// <summary>An organization's silicon isn't theirs to use any more.</summary>
    public event Action<RailItem>? Taken;
    /// <summary>Every event of the feed, for whoever wants it (an open chat, calls, notifications).</summary>
    public event Action<J>? Fed;
    public event Action? SignedOut;

    /// <summary>What was known last time shows at once; Beetle's answer replaces it a moment later.</summary>
    public void Restore()
    {
        if (hub.Session.Current is null) return;
        if (hub.Prefs["me"] is { IsObject: true } m) Me = new Me(m);
        if (hub.Prefs["features"] is { IsObject: true } f) Features = new Features(f);
        _blocked = hub.Prefs["blocked"].Text;
        if (hub.Prefs["rail"] is { IsObject: true } r)
        {
            var rail = new Rail(r);
            Items = rail.Items.Select(hub.Drafts.Restored).ToList();
            Hidden = rail.Hidden;
        }
    }

    // ---------- signing in and out ----------

    /// <summary>The same person signed in once more: for the apps Beetle did not ask for before, or as they chose this account again. Everything on this PC stays.</summary>
    internal async Task Renewed(SignIn had)
    {
        // The feed was the old sign-in's, and ends with it.
        if (_feed is not null) { hub.Attention.Dropped(); Reconnect(); }
        if (!had.Is(hub.Session.Current)) await Close(had);
        await Load();
    }

    /// <summary>Ends a sign-in that is not the one in use.</summary>
    internal async Task Close(SignIn s) { try { await Api.Request("POST", "/api/auth/logout", null, default, 20, s); } catch (ApiError) { } }

    public async Task SignOut()
    {
        try { await Api.Delete($"/api/phone/devices/{hub.Prefs.DeviceId.Enc()}"); } catch (ApiError) { }
        try { await Api.Post("/api/auth/logout"); } catch (ApiError) { }
        hub.Drafts.Clear();
        Forget();
        Places.Empty(hub.Places.Files);
    }

    /// <summary>Forgets everything of the sign-in on this PC (it ended, or the carbon signed out).</summary>
    public void Forget()
    {
        StopFeed();
        hub.Session.Clear();
        hub.Prefs.ClearForSignOut();
        hub.Chats.ForgetAll();
        _owed.Clear();
        _named = null;
        _own = null;
        OwnEmoji = [];
        hub.Attention.Forget();
        Me = null; _railRead++; Items = []; Hidden = []; _pendingPreviews.Clear(); Loaded = false; Problem = null;
        Invitations = []; Home = null; Silicons = []; Features = Features.None; Focused = null; _onScreenCid = null; _doings.Clear(); Counted = null; Quiet = Quiet.None; _blocked = null; Deaf = false;
        SignedOut?.Invoke();
        Places.Empty(hub.Places.Cache);
    }

    // ---------- reading ----------

    // What could not be read for want of a connection. The list and the invitations are not among it: they are read at every "hello".
    private readonly HashSet<string> _owed = [];
    private void Read(string what, ApiError? wrong = null) { if (wrong is { Soft: true }) _owed.Add(what); else _owed.Remove(what); }

    /// <summary>Beetle can be reached again, or for the first time since the start: what is still unread is read now.</summary>
    private async Task Owed()
    {
        if (_owed.Count == 0 || !SignedIn) return;
        if (_owed.Contains("me") && !await LoadMe()) return;
        await Task.WhenAll(_owed.ToList().Select(what => what switch { "features" => LoadFeatures(), "names" => LoadNames(), "silicons" => LoadSilicons(), "home" => LoadHome(), _ => Task.CompletedTask }));
    }

    /// <summary>Reads everything the app opens on. False when Beetle could not be reached or the sign-in is over.</summary>
    public async Task<bool> Load()
    {
        if (!await LoadMe()) return false;
        // Nothing else of it is answered until its organization allows what Beetle needs, or until what has to be settled is.
        if (Blocked is not null || Me!.Must) return true;
        await Task.WhenAll(Me.Terms ? hub.Trust.Ask() : Task.CompletedTask, Me.Terms ? hub.Trust.Blocks.Read() : Task.CompletedTask, LoadRail(), LoadInvitations(), LoadSilicons(), LoadFeatures(), LoadNames(), Me!.SeesHome ? LoadHome() : Task.CompletedTask);
        return true;
    }

    private async Task<bool> LoadMe()
    {
        J j;
        try { j = await Api.Get("/api/me"); }
        catch (ApiError e)
        {
            Problem = e.Saying;
            // None of the rest was even asked for.
            if (e.Soft) _owed.UnionWith(["me", "features", "names", "silicons", "home"]);
            RailChanged?.Invoke();
            return false;
        }
        return Took(j);
    }

    private bool Took(J j)
    {
        var me = new Me(j);
        if (me.Account is null) { if (SignedIn) Forget(); return false; }
        var must = Me?.Must == true;
        Me = me with { Offered = Me?.Offered == true };
        hub.Session.Called(me.Account.Id, me.Account.Uuid);
        Read("me");
        if (!me.SeesHome) Read("home");
        hub.Prefs["me"] = j;
        if (me.Org is { } o)
        {
            Blocks(o.State == "blocked" ? "" : null);
            // Which app it is, the list of this PC's accounts says.
            if (_blocked is "") _ = hub.Accounts?.Read();
        }
        if (me.Must && (!must || hub.Trust.Now is null)) _ = hub.Trust.Ask();
        MeChanged?.Invoke();
        if (must && !me.Must) Freed();
        return true;
    }

    // ---------- what has to be settled first (Trust) ----------

    /// <summary>Not even its feed is answered: another account's brings what comes for the rest.</summary>
    internal bool Deaf { get; private set; }
    /// <summary>An answer said that this account has something to settle, or can't be used now.</summary>
    internal void Stopped(bool feed)
    {
        if (feed && !Deaf) { Deaf = true; hub.Accounts?.Deaf(hub); }
        if (Me is { Must: false }) _ = LoadMe();
    }
    /// <summary>As its own address says it, which is newer than what is known of them.</summary>
    internal void Stands(J t)
    {
        if (Me is not { } me || me.Must == t.B("must")) return;
        Took(hub.Prefs["me"].With("trust", J.Obj(("state", t["state"]), ("next", t["next"]), ("must", t.B("must")))));
    }
    /// <summary>It is settled: everything is read, which was refused until now.</summary>
    private void Freed()
    {
        Deaf = false;
        if (hub.Accounts is { } all) { all.Freed(hub); return; }
        if (_feed is not null) Reconnect();
        _ = Load();
    }

    /// <summary>A silicon this account looks after: they know what it is, and it can't be blocked or reported.</summary>
    public bool Mine(Who w) => w.IsSilicon && (Silicons.Any(s => s.Id == w.Id && s.Role == "custodian") || Items.Concat(Hidden).Any(i => i.IsSilicon && i.Role == "custodian" && (i.AccountId == w.Id || i.Uuid is not null && i.Uuid == w.Uuid)));

    /// <summary>
    /// A silicon this account made: nobody needs to tell them what it is. In an organization that is its maker alone, not everybody who
    /// may use it. Not known: it isn't taken for theirs. (What they may do with one is <see cref="Mine"/>.)
    /// </summary>
    public bool Made(Who w)
    {
        if (!w.IsSilicon) return false;
        // (A chat that has no id yet goes by its key.)
        var s = Silicons.FirstOrDefault(s => s.Id == w.Id || w.Id == $"si:{s.Handle}" || w.Id == $"s:{s.Handle}" || w.Uuid is not null && s.Who.Uuid == w.Uuid);
        // One's own Home has only one's own, and the list of chats may be there before the silicons are.
        if (s is null) return !Space.IsOrg && Mine(w);
        return s.Role != "guest" && (!s.Raw["org"].IsObject || s.MakerId is { } by && by == MyId);
    }

    /// <summary>How they use Beetle with this account: "individual", a Home and silicons of their own.</summary>
    public async Task Begin(string way)
    {
        var said = await Api.Post("/api/me/start", J.Obj(("as", way)));
        // What the choice changed, not all there is about them.
        var me = hub.Prefs["me"];
        foreach (var (k, v) in said.Fields) me = me.With(k, v);
        Choice = null;
        Took(me);
        _ = hub.Accounts?.Read();
    }
    /// <summary>There is a Home with something to think with: the first silicon doesn't begin with that any more.</summary>
    public void HomeIsMade() { if (Me is { HomeMade: false }) Took(hub.Prefs["me"].With("home_made", true)); }
    /// <summary>They have no silicon yet, and there is nothing one could think with: the first silicon begins with the Home.</summary>
    public bool HomeFirst => Me is { } me && Silicons.Count == 0 && !Items.Any(i => i.IsSilicon && (me.Org is not null || i.Role == "custodian")) && (!me.HomeMade || Home is { Ready: false });

    private async Task LoadFeatures()
    {
        try { var f = await Api.Get("/api/chat/features"); Features = new Features(f); hub.Prefs["features"] = f; Read("features"); MeChanged?.Invoke(); } catch (ApiError e) { Read("features", e); }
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
            if (!owner.Is(hub.Session.Current) || read != _railRead) return;
            if (version != _railRevision && Loaded) { _ = Later(read); return; }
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
                hub.Attention.Listed(r);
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

    // Overtaken twice: once more when it is quieter, unless the list was read since.
    private async Task Later(int read) { await Task.Delay(1500); if (read == _railRead) await LoadRail(); }

    private static J WithoutDrafts(J rows) => J.Arr(rows.Items.Select(i => i.With("draftPreview", null).With("draftVersion", null)));
    private static List<RailItem> Sorted(IEnumerable<RailItem> items) { var l = items.ToList(); return l.OrderBy(x => x, Comparer<RailItem>.Create(RailItem.Compare)).ToList(); }

    /// <summary>For an account that isn't in use: what its list and its number say. The rest is read as it is opened.</summary>
    internal async Task LoadAside() { if (await LoadMe() && Blocked is null && !Me!.Must) await Task.WhenAll(LoadRail(), LoadInvitations(), hub.Asks.Load(), Space.IsOrg && Silicons.Count == 0 ? LoadSilicons() : Task.CompletedTask); }

    /// <summary>What waits here as Beetle counts it, while another account is in use. Null: nobody said.</summary>
    public int? Counted { get; internal set; }
    internal void Count(int n)
    {
        if (Counted == n) return;
        var less = n < Counted;
        Counted = n;
        // Read on another of their devices: which chat it was, the list knows, and what was said of it goes.
        if (less) _ = LoadRail(); else RailChanged?.Invoke();
    }

    /// <summary>Where this account works, as last said.</summary>
    public Space Space => Me?.Space ?? Space.Own;
    /// <summary>Whether it is muted, on all its devices.</summary>
    public Quiet Quiet { get; private set; } = Quiet.None;
    internal void Offers(bool on) { if (Me is not { } me || me.Offered == on) return; Me = me with { Offered = on }; MeChanged?.Invoke(); }
    internal void Took(Quiet q) { if (q == Quiet) return; Quiet = q; MeChanged?.Invoke(); }
    /// <summary>Whether this account is a Beetle of its own, as the list of this PC's accounts says. Null: it hasn't been asked.</summary>
    internal bool? Choice { get; set; }
    /// <summary>False: somebody who only uses an organization, and never said that they want a Beetle of their own.</summary>
    public bool Chosen => Choice ?? Me?.Start != "choose";
    /// <summary>Its organization doesn't allow an app that Beetle needs: which one, if it is known. Null: nothing is in the way.</summary>
    public string? Blocked => _blocked;
    private string? _blocked;
    /// <summary>It is in the way, or isn't any more. The sign-in stays either way, and so does what they were writing.</summary>
    /// <param name="app">Which one. Empty: it wasn't said. Null: nothing is in the way.</param>
    internal void Blocks(string? app)
    {
        if (app == _blocked || app is "" && _blocked is not null) return;
        var turned = app is null != _blocked is null;
        hub.Prefs["blocked"] = (_blocked = app) is { } a ? a : J.Null;
        if (turned) hub.Accounts?.Stopped(hub);
        MeChanged?.Invoke();
    }

    public async Task LoadInvitations()
    {
        try { Invitations = (await Api.Get("/api/inbox")).List("invitations", x => new Invitation(x)); InvitationsChanged?.Invoke(); } catch (ApiError) { }
    }

    public async Task<HomeView?> LoadHome()
    {
        try { Home = new HomeView(await Api.Get("/api/home")); Read("home"); HomeChanged?.Invoke(); return Home; } catch (ApiError e) { Read("home", e); return null; }
    }

    public async Task LoadSilicons()
    {
        try { Silicons = (await Api.Get("/api/silicons")).List("items", x => new SiliconSpec(x)); Read("silicons"); HomeChanged?.Invoke(); } catch (ApiError e) { Read("silicons", e); }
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

    // ---------- who is at work ----------

    // Whoever it is for, as the feed last said it. A Beetle from before there was this says nothing.
    private readonly Dictionary<string, Doing> _doings = [];
    /// <summary>What a silicon does now changed. Apart from the list, which isn't drawn again for it.</summary>
    public event Action<string>? DoingChanged;

    /// <summary>What it is at, while it runs; null when it is at nothing, or nobody said.</summary>
    public Doing? DoingOf(string? handle, string? state) => state == "running" && handle is not null ? _doings.GetValueOrDefault(handle) : null;

    private void Does(string handle, Doing? now)
    {
        if (_doings.GetValueOrDefault(handle) == now) return;
        if (now is null) _doings.Remove(handle); else _doings[handle] = now;
        DoingChanged?.Invoke(handle);
    }

    public string? DraftPreview(RailItem item) => _pendingPreviews.TryGetValue(item.Key, out var local) ? local.OrNull() : item.DraftPreview;

    /// <summary>A change made here wins over the list until Beetle has it.</summary>
    public void DraftChanged(string key, DraftState s)
    {
        if (s.PendingPreview is { } p) { _pendingPreviews[key] = p; RailChanged?.Invoke(); return; }
        _pendingPreviews.Remove(key);
        Change(key, i => i with { DraftPreview = s.Draft?.Preview, DraftVersion = s.Version });
    }

    public int Unread => Items.Where(i => i is { Muted: false, Blocked: false }).Sum(i => i.Unread) + Invitations.Count + hub.Asks.Waiting.Count();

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
        if (_feed is not null || hub.Trust.Out || hub.Session.Current is not { } owner) return;
        var stop = _feed = new CancellationTokenSource();
        _ = Follow();
        async Task Follow()
        {
            try
            {
                await foreach (var ev in Api.Stream($"/api/feed?tab={Tab}&says=1{(hub.Accounts is null ? "" : "&beside=1")}", stop.Token))
                {
                    if (stop.IsCancellationRequested || !owner.Is(hub.Session.Current)) return;
                    if (ev.Type == Api.Dropped) { _dropped = true; Connected = false; hub.Attention.Dropped(); hub.Accounts?.Dropped(); RailChanged?.Invoke(); continue; }
                    if (ev.Type == Api.Opened)
                    {
                        Connected = true;
                        if (_dropped) { hub.Chats.ResumeDrafts(); hub.Outbox.Later(); }
                        _dropped = false;
                    }
                    OnFeed(ev);
                }
            }
            catch (OperationCanceledException) { }
        }
    }

    private bool _dropped;
    public void StopFeed() { _feed?.Cancel(); _feed = null; Connected = false; }
    /// <summary>Another account is in use: its feed brings what comes for this one.</summary>
    internal void Rest()
    {
        StopFeed();
        hub.Attention.Rest();
        (Focused, _onScreenCid) = (null, null);
    }
    /// <summary>What comes for this account reaches it: by its own feed, or by the one that brings it for all.</summary>
    internal bool Live => Connected || hub.Accounts is { } all && all.Hears != hub && all.Hears.Repo.Connected;

    /// <summary>The PC slept: the line from before is gone, though nobody has said so yet.</summary>
    public void Reconnect() { StopFeed(); _dropped = true; StartFeed(); }

    /// <summary>One event of the feed. (Open to tests, which have no server to say it.)</summary>
    public void OnFeed(J ev)
    {
        if (ev.Said("for") is { } whose && hub.Accounts is { } all && (whose != MyId || ev.Type == "account.gone")) { all.Heard(ev, whose); return; }
        switch (ev.Type)
        {
            case "me": _ = LoadMe(); break;
            case "notify": hub.Loudness.Took(ev); break;
            case "today": hub.Today.Heard(); break;
            case "accounts": _ = hub.Accounts?.Read(); break;
            case "hello":
                hub.Accounts?.Greeted();
                _ = Greet();
                _ = LoadRail();
                _ = LoadInvitations();
                _ = Owed();
                break;
            case "rail" when ev["item"].IsObject:
                var next = new RailItem(ev["item"]);
                Upsert(ev.B("stale") ? next.KeepingPreview(Item(next.Key)) : next);
                if (!ev.B("stale")) hub.Chats.RefreshDrafts([next]);
                break;
            case "rail.gone" when ev.So("key") is { } k:
                var was = Item(k);
                Gone(k);
                // One of their organization's that isn't theirs to use any more. (What they removed here is gone from the list already.)
                if (was is { IsSilicon: true } && Space.IsOrg) { Silicons = [.. Silicons.Where(x => x.Handle != was.Handle)]; HomeChanged?.Invoke(); Taken?.Invoke(was); }
                break;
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
                if (ev["status"].Fields.ContainsKey("doing")) Does(h, Doing.Of(ev["status"]["doing"]));
                if (Silicon(h) is { } s) Took(new SiliconSpec(s.Raw.Merge(J.Obj(("status", ev["status"])))));
                break;
            // The whole set, on every new stream: what isn't in it is over.
            case "doings":
                foreach (var gone in _doings.Keys.Where(k => !ev["doings"].Fields.ContainsKey(k)).ToList()) Does(gone, null);
                foreach (var (who, now) in ev["doings"].Fields) Does(who, Doing.Of(now));
                break;
            case "doing" when ev.So("handle") is { } at: Does(at, Doing.Of(ev["doing"])); break;
            case "message" when ev.So("key") is { } key && ev["entry"].IsObject:
                // The list's own item arrives as `rail` too; until then the newest line moves the chat up.
                var e = new Entry(ev["entry"]);
                if (e.Bubbly && !e.Changed && Items.FirstOrDefault(i => i.Key == key) is { } it && string.CompareOrdinal(e.At ?? "", it.Last?.At ?? "") >= 0)
                    Upsert(it with
                    {
                        Unread = e.Mine || (hub.Attention.Knows ? ev.B("seen") : hub.Attention.OnScreen(key)) ? it.Unread : it.Unread + 1,
                        Last = new Last(e.Text.IsBlank() ? e.Label : e.Text, e.At, e.From, e.Mine), At = e.At ?? it.At,
                    });
                // Of an account that isn't in use only the message itself comes, and not the list's item for a new chat.
                else if (ev["chat"].IsObject && Item(key) is null) _ = LoadRail();
                break;
        }
        hub.Attention.Heard(ev);
        Fed?.Invoke(ev);
    }

    // First who is here, then the chat on screen: one left open at an empty desk is not read by it.
    private int _greets;
    private bool _greeting;
    private async Task Greet()
    {
        var mine = ++_greets;
        _greeting = true;
        await hub.Attention.Opened();
        if (mine != _greets) return;
        _greeting = false;
        await FocusNow(_onScreenCid);
    }

    /// <summary>Which chat is on screen: Beetle marks what arrives there read, and nothing notifies for it.</summary>
    public void Focus(string? key, string? cid)
    {
        Focused = key;
        _onScreenCid = cid;
        if (key is not null && hub.Attention.InFront) ReadHere(key);
        _ = FocusNow(cid);
    }

    /// <summary>The screen was locked or went off, or they are back: the chat on it is nobody's meanwhile.</summary>
    public Task Refocus() => FocusNow(_onScreenCid);

    private async Task FocusNow(string? cid)
    {
        if (_greeting) return;
        // Nobody looks at it behind other windows or on a dark screen, and one that waits in Requests is not said to be read.
        if (!hub.Attention.InFront || RequestOf(cid) is not null) cid = null;
        try { await Api.Post($"/api/feed/{Tab}/focus", J.Obj(("cid", cid ?? J.Null))); } catch (ApiError) { }
    }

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
    public void Wrote(string key)
    {
        if (Item(key)?.Request == true) Change(key, i => i with { Request = false });
        // Writing back lets them in: the request leaves the list, and Beetle says the rest.
        if (key.StartsWith("c:", StringComparison.Ordinal) && RequestOf(key[2..]) is { } inv) { Invitations = Invitations.Where(i => i.Key != inv.Key).ToList(); InvitationsChanged?.Invoke(); _ = Refocus(); _ = LoadRail(); }
    }

    /// <summary>The request that a chat is, while it waits for an answer.</summary>
    public Invitation? RequestOf(string? cid) => cid is null ? null : Invitations.FirstOrDefault(i => i.Kind == "request" && (i.Cid ?? i.Id) == cid);

    /// <summary>Someone let in, who could be saved under the name they go by.</summary>
    public event Action<Who>? LetIn;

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
            // Theirs now, and perhaps on screen already.
            if (accept) _ = Refocus();
            if (accept && r["contact"].Said("id") is not null) LetIn?.Invoke(new Who(r["contact"]));
            return (r["chat"].So("id") ?? (accept ? inv.Cid : null)) is { } id ? $"c:{id}" : null;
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

    // Whom a mention calls by name: contacts, and silicons of the carbon's own. Null until a Beetle that knows said so.
    private Dictionary<string, string>? _named;
    public bool KnowsNames => _named is not null;
    public string? NameOf(string id) => _named?.GetValueOrDefault(id);
    public async Task LoadNames()
    {
        try { _named = (await Api.Get("/api/people/mentions?q=")).List("items", x => new Who(x)).Where(w => w.Saved).GroupBy(w => w.Id).ToDictionary(g => g.Key, g => g.First().Label); Read("names"); NamesChanged?.Invoke(); }
        catch (ApiError e) { if (e.Status == 404) _named = null; Read("names", e); }
    }
    public event Action? NamesChanged;

    public async Task<List<Who>> Contacts() => (await Api.Get("/api/contacts")).List("items", x => new Who(x) with { Saved = true });
    /// <summary>Saves someone, or calls someone saved something else.</summary>
    public async Task<Who> SaveContact(string id, string? name)
    {
        var c = (await Api.Post("/api/contacts", J.Obj(("id", id), ("name", name.OrNull()))))["contact"];
        _ = LoadNames();
        _ = LoadRail();
        return new Who(c.IsObject ? c : J.Obj(("id", id), ("name", name)));
    }
    public async Task ForgetContact(string id) { await Api.Delete($"/api/contacts/{id.Enc()}"); _ = LoadNames(); _ = LoadRail(); }
    /// <summary>Their own emoji on Silicon DM, as last read.</summary>
    public List<Emojis.One> OwnEmoji { get; private set; } = [];
    private Task? _own;
    /// <summary>Reads them, once unless it is asked for again.</summary>
    public Task ReadOwnEmoji(bool again = false)
    {
        if (!again && _own is not null) return _own;
        return _own = Read();
        async Task Read()
        {
            await Task.Yield();
            var whose = hub.Session.Current;
            try
            {
                var got = (await Api.Get("/api/emoji/custom"))["items"].Items.Select(x => (Name: x.S("name").Trim(':'), Image: x.S("image")))
                    .Where(x => x.Name.Length > 0 && x.Image.StartsWith("https://", StringComparison.Ordinal)).Select(x => new Emojis.One($":{x.Name}:", x.Name, [x.Name], [], -1, x.Image)).ToList();
                if (whose is not null && whose.Same(hub.Session.Current)) OwnEmoji = got;
            }
            catch (ApiError) { _own = null; }
        }
    }
    public async Task<List<StickerPack>> Stickers() => (await Api.Get("/api/stickers")).List("items", x => new StickerPack(x)).Where(p => p.Stickers.Count > 0).ToList();

    public async Task<List<Who>> Search(string q, string? kind = null) =>
        (await Api.Get($"/api/people/search?q={q.Enc()}{(kind is null ? "" : $"&kind={kind}")}")).List("items", x => new Who(x));

    public async Task<string> StartChat(IEnumerable<string> members, string? title)
    {
        var made = await Api.Post("/api/chats", J.Obj(("members", J.Texts(members)), ("title", title.OrNull())));
        await LoadRail();
        return $"c:{made.S("id")}";
    }
}
