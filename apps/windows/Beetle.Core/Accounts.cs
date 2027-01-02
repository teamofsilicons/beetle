namespace Beetle.Core;

/// <summary>An account that came back from Silicon Accounts. <paramref name="Meant"/>: another one than this was meant.</summary>
public sealed record Arrival(Hub Hub, bool New, string? Meant);

/// <summary>An account that is over on this PC, and what is said of it. <paramref name="Why"/>: signed_out, by_admin, removed, left, ended.</summary>
public sealed record Gone(string Id, string Name, Space Space, string Why)
{
    /// <summary>When that was heard here. After thirty days it isn't offered any more.</summary>
    public DateTimeOffset At { get; init; }

    /// <summary>They aren't in that organization any more: nothing of it stays here, and it isn't offered again.</summary>
    public bool Out => Why is "removed" or "left";
}

/// <summary>
/// The accounts signed in on this PC, side by side. Each has everything of its own, a <see cref="Hub"/>: its sign-in, its
/// chats, its drafts, its files. One is in use: that is the one on screen, and its feed brings what comes for the others too
/// (docs/organizations.md, "Several accounts on one device"). So what belongs to one can never reach another: there is no
/// place where they meet but here.
/// </summary>
public sealed class Accounts : IDisposable
{
    private readonly ISeal _seal;
    private readonly string _version;
    private readonly HttpMessageHandler? _handler;
    private readonly Func<DateTimeOffset>? _clock;
    private readonly List<Hub> _all = [];
    private readonly Hub _nobody;

    public Places Places { get; }
    /// <summary>What is of this PC, whichever account is in use.</summary>
    public Prefs Prefs { get; }
    public SignIns SignIns { get; }
    /// <summary>This app's name for its feed. It is one app, whichever account it reads the feed with.</summary>
    public string Tab { get; } = "win-" + Guid.NewGuid().ToString("N")[..8];
    /// <summary>When something last sounded: several within three seconds make one sound, whichever accounts they are for.</summary>
    internal Sounded Sounded { get; } = new();

    /// <summary>One that is only theirs: organizations are made and joined with it, whichever account is in use. Null: none is signed in here.</summary>
    public Hub? Individual => _all.Contains(Now) && !Now.Repo.Space.IsOrg ? Now : _all.FirstOrDefault(h => !h.Repo.Space.IsOrg && h.Repo.Blocked is null);
    /// <summary>Whether there is an organization of theirs to open, to sign in to or to join.</summary>
    public bool HasOrgs => Device.Orgs.Count + Device.Invites.Count > 0 || Rows.Any(h => h.Repo.Space.IsOrg);

    /// <summary>In the order they were added.</summary>
    public IReadOnlyList<Hub> All => _all;
    public IEnumerable<Hub> Others => _all.Where(h => h != Now);
    /// <summary>The one in use. Nobody signed in: one of nobody, which can sign in and nothing else.</summary>
    public Hub Now { get; private set; }
    /// <summary>Those that are somebody's Beetle. An individual sign-in of somebody who only uses an organization is none (<see cref="Repo.Chosen"/>).</summary>
    public IEnumerable<Hub> Rows => _all.Where(h => h.Repo.Chosen || h == Now);
    /// <summary>With one there is nothing to tell apart, and no account is named anywhere.</summary>
    public bool Several => Rows.Skip(1).Any();

    /// <summary>Another one is about to be in use: what is on screen of this one lets go of it.</summary>
    public event Action<Hub>? Leaving;
    public event Action? Switched;
    /// <summary>One more is signed in, and is made ready; or one is over, and nothing of it is left.</summary>
    public event Action<Hub>? Came, Went;
    /// <summary>Its organization doesn't allow what Beetle needs: what the PC shows of it goes. It is still signed in.</summary>
    public event Action<Hub>? Blocked;
    /// <summary>It ended without them signing out here.</summary>
    public event Action<Gone>? Over;
    /// <summary>The list, or what it says of one: its name, what is unread, whether it is muted.</summary>
    public event Action? Changed;

    public Accounts(Places places, ISeal seal, string server, string version = "dev", HttpMessageHandler? handler = null, Func<DateTimeOffset>? clock = null)
    {
        (Places, _seal, _version, _handler, _clock) = (places, seal, version, handler, clock);
        Prefs = new Prefs(places);
        SignIns = new SignIns(places, seal);
        if (SignIns.Now is { } one) TakeOver(one);
        _nobody = new Hub(places, seal, new SessionStore(SignIns), Prefs, server, version, handler, clock, this);
        if (Prefs["server"].Text is { Length: > 0 } other) _nobody.Api.Server = other;
        foreach (var s in SignIns.All) _all.Add(Make(s));
        Now = Of(SignIns.Now) ?? _nobody;
    }

    private Hub Make(SignIn s)
    {
        var at = Places.Of(s);
        var hub = new Hub(at, _seal, new SessionStore(SignIns, s), new Prefs(at, Prefs), s.Base, _version, _handler, _clock, this);
        hub.Repo.Restore();
        hub.Repo.SignedOut += () => Left(hub);
        hub.Repo.RailChanged += Tell;
        hub.Repo.InvitationsChanged += Tell;
        hub.Repo.MeChanged += Tell;
        hub.Asks.Changed += Tell;
        return hub;
    }
    private void Tell() => Changed?.Invoke();

    private Hub? Of(SignIn? s) => s is null ? null : _all.FirstOrDefault(h => s.Is(h.Session.Current));
    public Hub? Find(string? id) => id is null ? null : _all.FirstOrDefault(h => h.Session.Current?.AccountId == id);
    /// <summary>By what its folders are called, which stays when its name changes: what a notification carries.</summary>
    public Hub? Named(string? name) => name is null ? null : _all.FirstOrDefault(h => h.Places.Account == name);

    // ---------- from when there was one ----------

    private const string Loose = "files_of";
    /// <summary>What lies in the folders of this PC and isn't any account's folder: one from before each had its own left it.</summary>
    private static List<FileSystemInfo> LooseIn(string dir) { try { return new DirectoryInfo(dir).EnumerateFileSystemInfos().Where(f => !(f is DirectoryInfo && Places.Fits(f.Name))).ToList(); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; } }

    /// <summary>
    /// Whoever updates keeps their sign-in, their chats and what they were writing. Their drafts and the log of this PC have been in
    /// folders of their own all along. What is kept of their settings goes over; pictures do too; and files stay where they are, as
    /// drafts say where a file lies, and go when this account signs out.
    /// </summary>
    private void TakeOver(SignIn one)
    {
        Prefs.Give(new Prefs(Places.Of(one), Prefs));
        foreach (var f in LooseIn(Places.Cache).OfType<FileInfo>()) try { f.MoveTo(Path.Combine(Places.Of(one).Cache, f.Name), true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        if (Prefs[Loose].IsNull && LooseIn(Places.Files).Count > 0) Prefs[Loose] = one.Name;
        if (!Prefs["last_account"].IsNull) Prefs["last_account"] = J.Null;
    }

    /// <summary>Everything that is kept of an account goes. A file that a program has open stays, and goes at the next start.</summary>
    private void Clear(string name)
    {
        foreach (var dir in new[] { Path.Combine(Places.Cache, name), Path.Combine(Places.Files, name), Path.Combine(Places.Drafts, name), Path.Combine(Places.Private, "Accounts", name) })
        {
            if (!Directory.Exists(dir)) continue;
            Places.Empty(dir);
            try { Directory.Delete(dir); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        if (Prefs[Loose].Text != name) return;
        foreach (var f in LooseIn(Places.Files)) try { if (f is DirectoryInfo d) d.Delete(true); else f.Delete(); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        Prefs[Loose] = J.Null;
    }

    /// <summary>What is kept here of accounts that aren't signed in, by their folders' names.</summary>
    private HashSet<string> Kept()
    {
        var all = new[] { Places.Cache, Places.Files, Places.Drafts, Path.Combine(Places.Private, "Accounts") }.Where(Directory.Exists).SelectMany(d => new DirectoryInfo(d).EnumerateDirectories()).Select(d => d.Name).Where(Places.Fits).ToHashSet();
        if (Prefs[Loose].Text is { } loose) all.Add(loose);
        all.ExceptWith(SignIns.All.Select(s => s.Name));
        return all;
    }

    // ---------- switching ----------

    public void Use(Hub hub) => Open(hub, true);

    private void Open(Hub hub, bool load)
    {
        if (hub == Now || hub != _nobody && !_all.Contains(hub)) return;
        var was = Now;
        Leaving?.Invoke(was);
        was.Repo.Rest();
        if (hub.Session.Current is { } s) SignIns.Use(s);
        Now = hub;
        (hub.Foreground, was.Foreground, hub.Covered, was.Covered) = (was.Foreground, false, was.Covered, false);
        hub.Repo.Counted = null;
        // What came for either while the feed changes hands was missed by both.
        Dropped();
        Switched?.Invoke();
        Changed?.Invoke();
        if (hub == _nobody) { Hear(); return; }
        Hear();
        if (load) _ = hub.Repo.Load();
    }

    /// <summary>
    /// Whose feed brings what comes for all of them: that of the one in use. While its organization doesn't allow what Beetle
    /// needs it has none, and another one's brings it.
    /// </summary>
    internal Hub Hears => Hearing(Now) ? Now : Others.FirstOrDefault(Hearing) ?? Now;
    private static bool Hearing(Hub h) => h.Repo is { Blocked: null, Deaf: false } && !h.Trust.Out;
    private Hub? _hearing;
    /// <summary>Exactly one of them listens.</summary>
    private void Hear()
    {
        var one = Hears;
        if (_hearing is { } was && was != one) was.Repo.Rest();
        _hearing = one == _nobody ? null : one;
        if (_hearing is null) return;
        one.Repo.StartFeed();
        one.Attention.Start();
    }

    /// <summary>An organization doesn't allow what Beetle needs, and nothing of that account works; or it does again, and all of it is read.</summary>
    internal void Stopped(Hub hub)
    {
        if (!_all.Contains(hub)) return;
        var on = hub.Repo.Blocked is null;
        if (!on) Blocked?.Invoke(hub);
        // (Before the first window there is no line yet.)
        if (_hearing is not null) Hear();
        if (on) _ = hub == Now ? hub.Repo.Load() : hub.Repo.LoadAside();
        Changed?.Invoke();
    }

    /// <summary>Beetle closed its feed to it: it is paused or leaving, or has something to settle.</summary>
    internal void Deaf(Hub hub) { if (_hearing is not null && _all.Contains(hub)) Hear(); }
    /// <summary>That is settled.</summary>
    internal void Freed(Hub hub)
    {
        if (!_all.Contains(hub)) return;
        if (_hearing is not null) { Hear(); if (_hearing == hub) hub.Repo.Reconnect(); }
        _ = hub == Now ? hub.Repo.Load() : hub.Repo.LoadAside();
        Changed?.Invoke();
    }

    /// <summary>The one in use begins: its feed, and who is here. The others bring what they have read since they were last open.</summary>
    public void Begin()
    {
        if (Now == _nobody) return;
        Hear();
        foreach (var h in Others.ToList()) _ = h.Repo.LoadAside();
    }

    /// <summary>The line of the one in use is gone, and with it what would come for the others.</summary>
    internal void Dropped() { foreach (var h in _all) h.Attention.Dropped(); }

    /// <summary>It is there again: what came for the others meanwhile is read, and told of once.</summary>
    internal void Greeted() { foreach (var h in _all.Where(h => h != Hears).ToList()) _ = h.Repo.LoadAside(); _ = Read(); }
    /// <summary>The PC slept: the line from before is gone, though nobody has said so yet.</summary>
    public void Asleep() => Hears.Repo.StopFeed();
    public void Awake() => Hears.Repo.Reconnect();

    // ---------- what the feed brings for the others ----------

    // What came for an account under an id nobody here has: it may have got another one a moment ago.
    private readonly List<(J Event, string Whose)> _unplaced = [];
    private readonly HashSet<string> _strangers = [];

    /// <summary>
    /// One event of the feed that says which account it is for. One that can't be placed waits until the list of accounts was read, and
    /// what comes after it waits with it, so that all of it is heard in order. Not one that is signed in here: nobody hears it.
    /// </summary>
    internal void Heard(J ev, string whose)
    {
        if (_unplaced.Count == 0 && Find(whose) is { } hub) { Heard(ev, hub); return; }
        if (_strangers.Contains(whose) && Find(whose) is null) return;
        _unplaced.Add((ev, whose));
        if (_unplaced.Count == 1) _ = Place();
    }
    /// <summary>How long after Beetle could not say who it is for it is asked once more.</summary>
    internal TimeSpan Later { get; set; } = TimeSpan.FromSeconds(2);
    private async Task Place()
    {
        await Read(true);
        if (_unread) { await Task.Delay(Later); await Read(true); }
        var all = _unplaced.ToList();
        _unplaced.Clear();
        // Who it is for is still not known when there was no answer: the next one for them asks again.
        foreach (var (ev, whose) in all) if (Find(whose) is { } hub) Heard(ev, hub); else if (!_unread) _strangers.Add(whose);
    }

    private void Heard(J ev, Hub hub)
    {
        switch (ev.Type)
        {
            case "account.gone" when ev.S("why") == "blocked": hub.Repo.Blocks(""); _ = Read(true); break;
            case "account.gone": End(hub, ev.Said("why") ?? "ended", ev.Said("name")); break;
            case "rail.unread": hub.Repo.Count(ev.I("chats") + ev.I("calls")); break;
            case "notify": hub.Loudness.Took(ev); break;
            default: hub.Repo.OnFeed(ev.With("for", null)); break;
        }
    }

    private readonly HashSet<Hub> _refused = [];
    /// <summary>It is just being left here: that it is over, Beetle says a moment later too.</summary>
    private Hub? _leaving;
    /// <summary>Beetle doesn't know its sign-in any more. Why, it says to whoever still has it.</summary>
    internal async void Refused(Hub hub)
    {
        if (!_all.Contains(hub) || hub == _leaving || hub.Session.Current is not { } s || !_refused.Add(hub)) return;
        var why = "ended";
        try { why = new DeviceList(await hub.Api.Request("GET", "/api/device/accounts", null, default, 5)).Accounts.FirstOrDefault(a => a.State == "ended" && (s.Uuid is not null && a.Uuid == s.Uuid || a.Id == s.AccountId))?.Why ?? why; } catch (ApiError) { }
        _refused.Remove(hub);
        if (s.Is(hub.Session.Current)) End(hub, why);
    }

    /// <summary>It ended somewhere else, or Silicon Accounts ended it.</summary>
    internal void End(Hub hub, string why, string? name = null)
    {
        if (!_all.Contains(hub) || hub == _leaving || hub.Trust.Out || hub.Session.Current is not { } s) return;
        var gone = new Gone(s.AccountId, name ?? hub.Repo.Me?.Account?.Name ?? s.AccountId, hub.Repo.Space, why) { At = (_clock ?? (() => DateTimeOffset.UtcNow))() };
        // Chats of an organization they aren't in any more are not theirs to keep. Signed out from elsewhere, what they were writing waits for them.
        if (gone.Out) hub.Drafts.Clear();
        hub.Repo.Forget();
        if (!gone.Out) Ended = [.. Ended.Where(e => e.Id != gone.Id), gone];
        Over?.Invoke(gone);
    }

    /// <summary>Those that ended without being signed out here: the menu offers to sign in with them again.</summary>
    public IReadOnlyList<Gone> Ended
    {
        get => Prefs["ended"].Items.Select(e => new Gone(e.S("id"), e.S("name"), new Space(e["space"]), e.S("why")) { At = When.Parse(e.S("at")) ?? default }).Where(e => e.At > (_clock ?? (() => DateTimeOffset.UtcNow))().AddDays(-30)).ToList();
        private set { Prefs["ended"] = value.Count == 0 ? J.Null : J.Arr(value.Select(e => J.Obj(("id", e.Id), ("name", e.Name), ("space", e.Space.Json), ("why", e.Why), ("at", When.Iso(e.At))))); Changed?.Invoke(); }
    }
    public void Forget(Gone e) => Ended = [.. Ended.Where(x => x.Id != e.Id)];

    /// <summary>The sign-in of one is over, whoever ended it: the one used before it is next.</summary>
    private void Left(Hub hub)
    {
        if (!_all.Remove(hub)) return;
        if (_hearing == hub) _hearing = null;
        if (hub == Now) Open(Of(SignIns.Now) ?? _nobody, true); else Hear();
        Went?.Invoke(hub);
        Changed?.Invoke();
    }

    // ---------- signing in and out ----------

    /// <summary>
    /// Takes the one-time code Beetle handed back after Silicon Accounts, with this PC's secret half. One that is signed in here
    /// already gets its newer sign-in, and everything of it stays; any other is added. Either way it is the one in use from then on.
    /// </summary>
    /// <param name="server">The Beetle it was begun at.</param>
    /// <param name="code">What the browser brought back.</param>
    /// <param name="verifier">This PC's secret half.</param>
    /// <param name="meant">The account they were asked to choose. They can choose another all the same.</param>
    public async Task<Arrival> Redeem(string server, string code, string verifier, string? meant = null)
    {
        var r = await Now.Api.Post($"{server}/api/auth/app/redeem", J.Obj(("code", code), ("verifier", verifier)));
        if (r.Said("sid") is not { } sid) throw new ApiError(500, "bad_answer", "Beetle didn’t finish the sign-in.", "Try again.");
        var s = new SignIn(server, sid, r["account"].S("id")) { Uuid = r["account"].Said("uuid") };
        if (meant == s.AccountId) meant = null;
        Ended = [.. Ended.Where(e => e.Id != s.AccountId)];
        if (_all.FirstOrDefault(h => s.Same(h.Session.Current)) is { } had)
        {
            var was = had.Session.Current!;
            had.Session.Save(s);
            Open(had, false);
            await had.Repo.Renewed(was);
            return new(had, false, meant);
        }
        if (_all.Count >= SignIns.Most)
        {
            await Now.Repo.Close(s);
            throw new ApiError(409, "too_many_accounts", "Ten accounts fit on one device.", "Sign out of one first.");
        }
        // Whoever was here before may have left things for their own next sign-in. Nobody else finds them.
        var left = Kept();
        if (_all.Count == 0) left.Remove(s.Name); else left.IntersectWith([s.Name]);
        foreach (var name in left.Where(n => n != s.Name || Prefs["whose"][n].Text is { } u && s.Uuid is not null && u != s.Uuid)) Clear(name);
        s = SignIns.Put(s, _all.Count == 0);
        Whose(s);
        var hub = Make(s);
        _all.Add(hub);
        Came?.Invoke(hub);
        await hub.Repo.Load();
        if (!_all.Contains(hub)) throw new ApiError(401, "unauthenticated", "That sign-in ended right away.", "Try again.");
        Open(hub, false);
        return new(hub, true, meant);
    }

    // A name can be somebody else's later. What was left under it is theirs who left it.
    private void Whose(SignIn s) { if (s.Uuid is { } u) Prefs["whose"] = (Prefs["whose"] is { IsObject: true } w ? w : J.Obj()).With(s.Name, u); }

    /// <summary>What has to be done before an account is signed out, while it still can: this PC is taken off its list.</summary>
    public Func<Hub, Task>? Before { get; set; }

    public async Task SignOut(Hub hub)
    {
        if (!_all.Contains(hub)) return;
        var name = hub.Places.Account!;
        if (Before is { } first) await first(hub);
        await hub.Repo.SignOut();
        Clear(name);
    }

    /// <summary>Leaving the organization an account is of. The account is over with it, and nothing of it stays on this PC. When that is refused, everything is as it was.</summary>
    /// <param name="hub">The account.</param>
    /// <param name="typed">Its handle, typed to be sure.</param>
    public async Task LeaveOrg(Hub hub, string typed)
    {
        if (!_all.Contains(hub)) return;
        var (name, id, called, space) = (hub.Places.Account!, hub.Session.Current!.AccountId, hub.Repo.Me?.Account?.Name ?? "", hub.Repo.Space);
        _leaving = hub;
        try { await hub.Api.Post("/api/org/leave", J.Obj(("handle", typed.Trim()))); } catch (ApiError) { _leaving = null; throw; }
        hub.Drafts.Clear();
        hub.Repo.Forget();
        _leaving = null;
        Clear(name);
        Over?.Invoke(new(id, called, space, "left") { At = (_clock ?? (() => DateTimeOffset.UtcNow))() });
    }

    /// <summary>All of them, the one in use last: nobody sees them go by one after the other.</summary>
    public async Task SignOutAll()
    {
        foreach (var h in Others.ToList()) await SignOut(h);
        if (Now != _nobody) await SignOut(Now);
    }

    // ---------- what Beetle says of them ----------

    /// <summary>Organizations they are in that aren't signed in here, and invitations that wait for them.</summary>
    public DeviceList Device { get; private set; } = new(J.Null);
    private Task? _reading;
    private Hub? _readBy;
    /// <summary>It could not be read the last time, and may be a moment later.</summary>
    private bool _unread;

    /// <summary>Reads how each of them stands: what is unread, whether it is muted, and what else they could open here.</summary>
    /// <param name="anew">Something was just changed: an answer that is under way is from before that.</param>
    public Task Read(bool anew = false)
    {
        if (Now == _nobody) return Task.CompletedTask;
        Task Ask() { _readBy = Now; return _reading = Asks(_reading); }
        // Whoever asks meanwhile gets the same answer, unless another one is in use by then: its own invitations are in it.
        return _reading is { } going && _readBy == Now && !anew ? going : Ask();
    }
    private async Task Asks(Task? before)
    {
        if (before is not null) await before; else await Task.Yield();
        var (by, mine) = (Now, _reading);
        try
        {
            Device = new DeviceList(await Now.Api.Get("/api/device/accounts"));
            _unread = false;
            foreach (var row in Device.Accounts.ToList())
                if ((_all.FirstOrDefault(h => row.Uuid is not null && h.Session.Current?.Uuid == row.Uuid) ?? Find(row.Id)) is { } hub)
                {
                    // Its name can have changed since: what the feed says it is for goes by the new one.
                    if (row.State == "ended") { End(hub, row.Why ?? "ended"); continue; }
                    hub.Session.Called(row.Id, row.Uuid);
                    if (hub != Now && row.State == "ok") hub.Repo.Count(row.Unread);
                    hub.Repo.Took(row.Quiet);
                    hub.Repo.Choice = row.Chosen;
                    hub.Repo.Blocks(row.State == "blocked" ? row.Why ?? "" : null);
                }
            Changed?.Invoke();
        }
        // A Beetle from before this has no such list, and one that can't be reached is asked again.
        catch (ApiError e) { _unread = e.Soft; }
        finally { if (_readBy == by && _reading == mine) _reading = null; }
    }

    /// <summary>What waits in one of them, as its number says it.</summary>
    public int UnreadOf(Hub hub) => hub.Repo.Blocked is not null ? 0 : hub == Now ? hub.Repo.Unread : hub.Repo.Counted ?? hub.Repo.Unread;
    /// <summary>What waits in the others that aren't muted.</summary>
    public int Elsewhere => Others.Where(h => !h.Repo.Quiet.Muted).Sum(UnreadOf);
    /// <summary>The app's own number: all accounts that aren't muted.</summary>
    public int Unread => Elsewhere + (Now.Repo.Quiet.Muted ? 0 : UnreadOf(Now));

    /// <summary>Muted on all its devices: nothing shows or sounds, messages are only counted. Shown at once, and taken back if Beetle didn't keep it.</summary>
    /// <param name="hub">Which account.</param>
    /// <param name="until">Null: until they turn it on.</param>
    /// <param name="calls">Calls ring all the same.</param>
    public Task Mute(Hub hub, DateTimeOffset? until, bool calls = true) => hub.Loudness.Set(new Mute(until, calls));
    public Task Unmute(Hub hub) => hub.Loudness.Set((Mute?)null);

    public void Dispose() { foreach (var h in _all) h.Dispose(); _nobody.Dispose(); }
}

/// <summary>Shared by all accounts here (<see cref="Attention.Now(bool)"/>).</summary>
public sealed class Sounded { public DateTimeOffset At { get; set; } }

/// <summary>Where an account works: in an organization, or on its own.</summary>
public sealed record Space(string Name, string? OrgId, string? Logo)
{
    public static readonly Space Own = new("Individual", null, null);
    public Space(J j) : this(j.Said("name") ?? "Individual", j.S("kind") == "organization" ? j.Said("org_id") : null, j.Said("logo_url")) { }
    public bool IsOrg => OrgId is not null;
    public J Json => J.Obj(("kind", IsOrg ? "organization" : "individual"), ("name", Name), ("org_id", OrgId), ("logo_url", Logo));
}

/// <summary>An organization they are in, as a short row says it.</summary>
public sealed record OrgHere(string Id, string Name, string? Logo, string? Account, string? Role)
{
    public Space Space => new(Name, Id, Logo);
    /// <summary>"alex.acme · Admin"</summary>
    public string About => string.Join(" · ", new[] { Account is { } a ? AccountMenu.Bare(a) : null, MyOrg.Word(Role) }.OfType<string>());
    public OrgHere(J j) : this(j.S("org_id"), j.Said("name") ?? j.S("org_id"), j.Said("logo_url"), j["work_account"].Said("id"), j.Said("role")) { }
}

/// <summary>How one account of this PC stands (<c>GET /api/device/accounts</c>).</summary>
public sealed record DeviceAccount(string Id, string? Uuid, string State, string? Why, int Unread, Quiet Quiet, string? Role, bool Chosen)
{
    public DeviceAccount(J j) : this(j["account"].S("id"), j["account"].Said("uuid"), j.Said("state") ?? "ok", j.Said("why"), j["unread"].I("chats") + j["unread"].I("calls"), new Quiet(j["notify"]), j.Said("role"), j["chosen"].Flag ?? true) { }
}

public sealed record DeviceList(List<DeviceAccount> Accounts, List<OrgHere> Orgs, List<Org.OrgInvite> Invites, bool Away, string? Individual)
{
    public DeviceList(J j) : this(j.List("accounts", x => new DeviceAccount(x)), j.List("orgs", x => new OrgHere(x)), j.List("invites", x => new Org.OrgInvite(x)), j.B("away"), j["individual"].Said("id")) { }
}

/// <summary>Whether an account is muted on all its devices, and until when. Without a time: until it is turned on again.</summary>
public sealed record Quiet(bool On, DateTimeOffset? Until, bool Hours)
{
    public static readonly Quiet None = new(false, null, false);
    public bool Muted => On && (Until is not { } u || u > DateTimeOffset.UtcNow);

    /// <summary>As the list of accounts says it, in short, or as the account's own settings do.</summary>
    public Quiet(J j) : this(j["muted"].Flag ?? j["mute"].IsObject, When.Parse(j.Said("muted_until") ?? j["mute"].Said("until")), j.B("quiet_now")) { }
}
