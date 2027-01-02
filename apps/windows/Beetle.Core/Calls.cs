namespace Beetle.Core;

/// <summary>A call's audio: Silicon Ring's room, the microphone and the speakers. The app has the real one.</summary>
public interface ICallAudio
{
    /// <summary>The cameras of the room that is joined now, a new one with each join.</summary>
    ICallSight? Sight { get; }
    event Action? Lost;
    event Action<bool>? Speaking;
    /// <summary>Joins the room. Throws when it could not. False: joined, but there is no microphone.</summary>
    Task<bool> Join(MediaGrant grant, bool muted);
    Task Leave();
    void Mute(bool on);
    /// <summary>"ring" (someone calls), "ringback" (it rings for them), "connected", "ended", or null for quiet.</summary>
    void Tone(string? name);
}

public enum CallPhase { Starting, Ringing, Joining, On, Voicemail, Over }

/// <summary>The call on this PC, as its window shows it.</summary>
public sealed record CallNow(string? Key, string Title, Who Who, bool Group)
{
    /// <summary>The account the call is of. It stays so while another one is in use.</summary>
    public Hub? By { get; init; }
    public bool Incoming { get; init; }
    public string? RingId { get; init; }
    public CallPhase Phase { get; init; } = CallPhase.Starting;
    public string Words { get; init; } = "Calling…";
    public DateTimeOffset? AnsweredAt { get; init; }
    public bool Joined { get; init; }
    public bool Muted { get; init; }
    public bool MicOff { get; init; }
    public string? Note { get; init; }
    public List<Face> People { get; init; } = [];
    /// <summary>The ids of everybody on it, still rung, or about to be: nobody of them can be added.</summary>
    public List<string> There { get; init; } = [];
    /// <summary>Who else is on it now, wherever their camera may be on.</summary>
    public List<Other> Others { get; init; } = [];
    /// <summary>A camera can be turned on in it: somebody is on it who can see, and this Ring has video.</summary>
    public bool Films { get; init; }
    /// <summary>This PC's screen can be shown in it, in the camera's place: there is one picture of each person.</summary>
    public bool Shares { get; init; }
    /// <summary>What became of the camera, until it is tried again.</summary>
    public CameraTrouble? Trouble { get; init; }
    /// <summary>The device this call was sent to and that has not taken it yet.</summary>
    public string? Sending { get; init; }
    public bool Over => Phase == CallPhase.Over;
}

/// <summary>
/// Silicon Ring calls from Beetle: placing one to a silicon, a person or a group, answering one, its
/// audio, and ending it. Beetle passes each request on to Ring; Ring says how the call goes, read every
/// second and a half while it is on. A PC is on one call at a time, and every account signed in on it can have it: a call
/// goes on as the account it began with, whichever is in use meanwhile.
/// </summary>
public sealed class Calls
{
    private Hub _front;
    private readonly HashSet<Hub> _of = [];
    private Hub? _waits;
    // The call's own account; without a call, the one in use.
    private Hub _hub => Now?.By ?? _front;
    private readonly ICallAudio _audio;
    private readonly ICameras? _cameras, _screens;
    private readonly Dictionary<string, CancellationTokenSource> _expiry = [];
    private readonly HashSet<string> _asked = [];
    private CallCamera? _camera, _screen;
    // What the call went by as it began, unless it is a group's own.
    private CallTitle? _title;
    // Those being added: Beetle has not answered yet. And those it rang, by invitation, until it is known whether they came.
    private List<Who> _coming = [];
    private readonly Dictionary<string, Who> _added = [];
    // Counts what was done to the call from here: a reading of it asked for before that is older. And what was asked of the camera and the screen.
    private int _answers, _picture;
    private ICallSight? _sight;
    private string _identity = "";
    private bool _began, _sees;
    private List<string> _silicons = [];
    private DateTimeOffset _looked;
    private int _gen, _tries;
    private RingCall? _call;
    private RingAccount? _me;
    private string? _invitation;
    private bool _rejoining, _lost, _saidOn;
    private DateTimeOffset _joinedAt;
    private (string Stop, string Key)? _placing;

    public CallNow? Now { get; private set; }
    /// <summary>Calls ringing this carbon now, newest last.</summary>
    public List<Ringing> Rings { get; } = [];
    /// <summary>What waits for the carbon to agree to the notice (asked once, before the first call).</summary>
    public Action? Waiting { get; private set; }
    /// <summary>Of the account that is about to call; without one, of the one in use.</summary>
    public CallNotice Notice => new(_waits ?? _front);
    private static bool Agreed(Hub by) => new CallNotice(by).Agreed;
    public bool Voice { get; private set; }
    public bool Busy => Now is { Over: false };
    // Somebody else's call rings here: nothing of this one's is played over it.
    private bool RingsHere => Rings.Any(Heard);
    /// <summary>Whether calls ring on this PC: they do, until the person turns it off here.</summary>
    public bool Aloud => _hub.Prefs.On("ring_here", true);
    /// <summary>It rings and comes up. Otherwise it only shows in Beetle: this PC doesn't ring, or that account isn't to.</summary>
    public bool Heard(Ringing r) => Aloud && (r.By ?? _front).Attention.MayRing;
    /// <summary>What is shown of it. One for another account that isn't to ring shows nowhere; for the one in use it is there without a sound.</summary>
    public List<Ringing> ToShow => [.. Rings.Where(r => (r.By ?? _front) == _front || r.By!.Attention.MayRing)];
    public TimeSpan Beat { get; set; } = TimeSpan.FromSeconds(1.5);

    /// <summary>Which of the carbon's Beetles this is, and what they call it: Beetle keeps track of who has a call.</summary>
    public string Client => _hub.Repo.Tab;
    public string Device { get; init; } = Environment.MachineName;
    private List<OnCall> _on = [];
    /// <summary>A call the carbon is on somewhere else, that could be moved here.</summary>
    public OnCall? Elsewhere => Busy ? null : _on.FirstOrDefault(c => c.Client != Client && Offers.All(o => o.RingId != c.RingId));
    /// <summary>Calls the person sent here from another of their devices, newest last.</summary>
    public List<CallOffer> Offers { get; } = [];
    /// <summary>Their other devices that can be reached: where the call here can be sent.</summary>
    public List<RingDevice> Places { get; private set; } = [];
    private List<GroupCall> _going = [];
    /// <summary>Calls that go on in groups without the carbon.</summary>
    public IReadOnlyList<GroupCall> AllGoing => [.. _going.Where(c => c.By == _front)];
    /// <summary>The call that goes on in this chat without the carbon, which they can join.</summary>
    public GroupCall? Going(string key) => _going.FirstOrDefault(c => c.By == _front && c.Key == key && !(Busy && Now!.RingId == c.RingId));
    /// <summary>The person's own camera in this call.</summary>
    public CallCamera? Camera => _camera;
    /// <summary>Their screen goes out.</summary>
    public bool Sharing => Busy && _screen?.Wanted == true;
    public ICallSight? Sight => _sight;
    /// <summary>Whose picture there is, of those on the call. Nobody's: the call looks as one with sound does.</summary>
    public bool Seen => Now is { Phase: CallPhase.On } n && _sight is { } s && n.Others.Any(o => s.On.ContainsKey(o.Identity));
    /// <summary>What is said of this PC's screen while it is shown, and of the silicons on the call.</summary>
    public string? Shown => !Sharing ? null : "You’re sharing your screen" + (_silicons.Count == 0 ? "" : $". {NamesOf(_silicons)} {(_sees ? "can" : "can’t")} see it");
    /// <summary>Whether the call's silicons can see this person's video: said from the moment a camera is on, theirs or somebody's.</summary>
    public string? SeenBy => Busy && !Sharing && (Seen || _camera?.Wanted == true) && _silicons.Count > 0 ? $"{NamesOf(_silicons)} {(_sees ? "can" : "can’t")} see your video" : null;

    public event Action? Changed;
    /// <summary>A call started ringing here (for the notification and the incoming window).</summary>
    public event Action<Ringing>? Rang;
    public event Action<string>? RingStopped;
    /// <summary>A call was sent to this PC, and no longer is.</summary>
    public event Action<CallOffer>? Offered;
    public event Action<string>? OfferEnded;

    /// <param name="hub">The account in use. Others can follow (<see cref="Follow"/>).</param>
    /// <param name="audio">The call's sound and its room.</param>
    /// <param name="cameras">This PC's cameras.</param>
    /// <param name="screens">This PC's screens, which go out as a camera does.</param>
    public Calls(Hub hub, ICallAudio audio, ICameras? cameras = null, ICameras? screens = null)
    {
        _front = hub;
        _audio = audio;
        _cameras = cameras;
        _screens = screens;
        audio.Lost += () => _ = Rejoin(_gen);
        audio.Speaking += on => { if (Voice != on) { Voice = on; Changed?.Invoke(); } };
        Follow(hub);
    }

    /// <summary>One more account whose calls ring here.</summary>
    public void Follow(Hub hub)
    {
        if (!_of.Add(hub)) return;
        hub.Repo.Fed += ev => OnFeed(hub, ev);
        // A notice left on screen was theirs: the next person is asked themself. What is another account's goes on.
        hub.Repo.SignedOut += () =>
        {
            _of.Remove(hub);
            if (_waits == hub) NotNow();
            if (Busy && _hub == hub) { HangUp(); Places = []; }
            Silence(hub);
            foreach (var k in _films.Keys.Where(k => k.Of == hub).ToList()) _films.Remove(k);
        };
    }

    /// <summary>Nothing of that account rings or is offered here any more. A call they are in goes on.</summary>
    public void Silence(Hub hub)
    {
        foreach (var r in Rings.Where(r => r.By == hub).ToList()) RingGone(r.RingId);
        foreach (var o in Offers.Where(o => o.By == hub).ToList()) OfferGone(o.RingId, null);
        (_going, _on) = ([.. _going.Where(c => c.By != hub)], [.. _on.Where(c => c.By != hub)]);
        Changed?.Invoke();
    }

    /// <summary>Another account is in use: calls placed from here on are its own. One that is on goes on as what it is.</summary>
    public void Front(Hub hub) { _front = hub; Follow(hub); if (Waiting is not null) NotNow(); else Changed?.Invoke(); }

    // ---------- calls coming in ----------

    private void OnFeed(Hub by, J ev)
    {
        switch (ev.Type)
        {
            case "calls":
                var list = ev.List("ringing", x => new Ringing(x) { By = by });
                foreach (var r in Rings.Where(r => (r.By ?? _front) == by && list.All(x => x.RingId != r.RingId)).ToList()) RingGone(r.RingId);
                foreach (var r in list) RingIn(r);
                if (ev["on"].IsArray) On(by, ev);
                if (ev["open"].IsArray) Open(by, ev);
                var sent = ev.List("offers", x => new CallOffer(x) { By = by });
                foreach (var o in Offers.Where(o => (o.By ?? _front) == by && sent.All(x => x.RingId != o.RingId)).ToList()) OfferGone(o.RingId, null);
                foreach (var o in sent) OfferIn(o, true);
                break;
            case "call.offer" when ev["offer"].IsObject: OfferIn(new CallOffer(ev["offer"]) { By = by }, ev.B("here")); break;
            case "call.offer.gone" when ev.So("ringid") is { } id: OfferGone(id, ev.Said("reason")); break;
            case "call.on": On(by, ev); break;
            case "call.open": Open(by, ev); break;
            case "call.ring" when ev["call"].IsObject: RingIn(new Ringing(ev["call"]) { By = by }); break;
            case "call.gone" when ev.So("ringid") is { } id: RingGone(id); break;
            // Only the audio is let go of: leaving the call would end it for the carbon where it is now.
            case "call.moved" when ev.So("ringid") is { } id && id == Now?.RingId && Busy && ev.So("client") != Client: Finish(ev.Said("device") is { } d ? $"Moved to {d}" : "Moved to another device", true); break;
        }
    }

    private void Open(Hub by, J ev)
    {
        var open = ev.List("open", x => new GroupCall(x) { By = by }).Where(c => c.RingId.Length > 0 && c.Cid.Length > 0).ToList();
        if (open.Count == 0 && _going.All(c => c.By != by)) return;
        _going = [.. _going.Where(c => c.By != by), .. open];
        Changed?.Invoke();
    }

    private void On(Hub by, J ev) { _on = [.. _on.Where(c => c.By != by), .. ev.List("on", x => new OnCall(x) { By = by }).Where(c => c.RingId.Length > 0)]; Changed?.Invoke(); }

    /// <summary>
    /// What goes with each request that hands back a grant. "silicon_video" is this app's word that they agreed to today's
    /// notice, and Ring lets silicons see their camera because of it: it is there with that yes, and never without.
    /// </summary>
    private J Me(Hub by, params (string, J?)[] more) => J.Obj([("client", Client), ("name", Device), ("silicon_video", Agreed(by) ? (J)true : null), .. more]);

    /// <summary>The call goes on here, and the other device lets go of it.</summary>
    public void MoveHere(OnCall c) => Agreed(c.By ?? _front, by =>
    {
        if (Busy) return;
        _invitation = null;
        Begin(new CallNow(null, c.With.Label, c.With, c.Group) { By = by, RingId = c.RingId, Phase = CallPhase.Joining, Words = "Moving here…" }, async () =>
        {
            var media = await by.Api.Post($"/api/calls/{c.RingId.Enc()}/media", Me(by, ("take", true)));
            if (media["call"].IsObject) return media;
            var call = await by.Api.Get($"/api/calls/{c.RingId.Enc()}?after=0");
            return J.Obj(("call", call["call"]), ("media", media["media"]));
        });
    });

    // ---------- a call sent from one of their devices to another ----------

    private void OfferIn(CallOffer o, bool here)
    {
        if (o.RingId.Length == 0) return;
        // Of the call that is on here: another of their devices is asked to take it.
        if (Busy && Now!.RingId == o.RingId) { Set(u => u with { Sending = o.To.Called }); return; }
        if (!here) return;
        if (_expiry.Remove(o.RingId + "|offer", out var t)) t.Cancel();
        var known = Offers.RemoveAll(x => x.RingId == o.RingId) > 0;
        Offers.Add(o);
        Changed?.Invoke();
        // No ringing: they asked for it themselves.
        if (!known) Offered?.Invoke(o);
        Expire(o);
    }

    private async void Expire(CallOffer o)
    {
        var stop = _expiry[o.RingId + "|offer"] = new CancellationTokenSource();
        try { await Task.Delay(Math.Clamp(o.ExpiresInMs ?? 60_000, 1, 60_000), stop.Token); OfferGone(o.RingId, null); } catch (OperationCanceledException) { }
    }

    private void OfferGone(string ringid, string? reason)
    {
        if (_expiry.Remove(ringid + "|offer", out var t)) t.Cancel();
        if (Offers.RemoveAll(o => o.RingId == ringid) > 0) { OfferEnded?.Invoke(ringid); Changed?.Invoke(); }
        if (Busy && Now!.RingId == ringid && Now.Sending is { } name) { Set(u => u with { Sending = null }); if (reason is "declined" or "expired") Mention(reason == "declined" ? $"Not taken on {name}." : $"No answer on {name}."); }
    }

    /// <summary>Takes a call sent here. One that is on here ends.</summary>
    public void Take(string ringid)
    {
        if (Offers.FirstOrDefault(o => o.RingId == ringid) is not { } o) return;
        OfferGone(ringid, null);
        if (Busy) HangUp();
        MoveHere(new OnCall(o.RingId, o.With, o.Group, o.Others, null, null) { By = o.By });
    }

    public void NotHere(string ringid) { var by = Offers.FirstOrDefault(o => o.RingId == ringid)?.By ?? _front; OfferGone(ringid, null); _ = Quietly(by.Api.Delete($"/api/calls/{ringid.Enc()}/send")); }

    // Said in the call for a while.
    private async void Mention(string words)
    {
        Set(u => u with { Note = words });
        await Task.Delay(7000);
        if (Now?.Note == words) Set(u => u with { Note = null });
    }

    /// <summary>Which of their devices the call can be sent to: asked when it is on, every 20 seconds after, and as the list is opened.</summary>
    public async Task FindPlaces()
    {
        _looked = DateTimeOffset.UtcNow;
        try
        {
            var all = (await _hub.Api.Get("/api/calls/devices")).List("devices", x => new RingDevice(x)).Where(d => d.Reachable && d.Id.Length > 0).ToList();
            if (all.SequenceEqual(Places)) return;
            Places = all;
            Changed?.Invoke();
        }
        catch (ApiError) { /* as it was: asked again in a while */ }
    }

    /// <summary>Asks another device to take the call. It stays here until that one does.</summary>
    public async void SendTo(RingDevice d)
    {
        if (!Busy || Now!.RingId is not { } id) return;
        var g = _gen;
        Set(u => u with { Sending = d.Called, Note = null });
        try { await _hub.Api.Post($"/api/calls/{id.Enc()}/send", J.Obj(("device", d.Id))); }
        catch (ApiError e)
        {
            if (!Alive(g) || Now!.Sending != d.Called) return;
            Set(u => u with { Sending = null });
            Mention(e.Saying);
            await FindPlaces();
        }
    }

    public void TakeBack()
    {
        if (!Busy || Now!.Sending is null || Now.RingId is not { } id) return;
        Set(u => u with { Sending = null });
        _ = Quietly(_hub.Api.Delete($"/api/calls/{id.Enc()}/send"));
    }

    // ---------- video ----------

    private readonly Dictionary<(Hub Of, string Key), Task<bool>> _films = [];
    /// <summary>Whether this chat can be called with video: its people, or a silicon where Ring lets it see. Asked once.</summary>
    public async Task<bool> Films(string key)
    {
        if (_cameras is null) return false;
        var by = (_front, key);
        async Task<bool> Ask() { var j = await What(by._front, key); return j.B("available") && j.B("video"); }
        if (!_films.TryGetValue(by, out var asked)) asked = _films[by] = Ask();
        try { return await asked; } catch (ApiError) { if (_films.GetValueOrDefault(by) == asked) _films.Remove(by); return false; }
    }

    // Asked before a call, also of somebody who agreed to nothing yet: this app can show what silicons see.
    private static Task<J> What(Hub by, string key) => by.Api.Get($"{Chat.PathOf(key)}/call?silicon_video=1");

    public Task<List<CameraInfo>> AllCameras() => _cameras?.All() ?? Task.FromResult(new List<CameraInfo>());

    /// <summary>Their own choice, every time. Nothing else turns it on.</summary>
    public async void Film(bool on)
    {
        if (!Busy || _camera is not { } c) return;
        if (on && Now!.Phase == CallPhase.Voicemail) return;
        var mine = ++_picture;
        Set(u => u with { Trouble = null });
        // There is one picture of each person: the screen makes way first.
        if (on && _screen is { Wanted: true } s) { await s.Want(false); if (mine != _picture || _camera != c) return; }
        await c.Want(on);
    }

    public Task<List<CameraInfo>> AllScreens() => _screens?.All() ?? Task.FromResult(new List<CameraInfo>());

    /// <summary>Shows this screen of the PC to everybody on the call, in the camera's place, until they stop it or the call ends.</summary>
    public async void Share(string screen)
    {
        if (!Busy || !Now!.Shares || _screen is not { } s || s.Wanted) return;
        var mine = ++_picture;
        Set(u => u with { Trouble = null });
        s.Choose(screen);
        if (_camera is { Wanted: true } c) { await c.Want(false); if (mine != _picture || _screen != s || !Busy) return; }
        await s.Want(true);
    }

    public void Unshare() { _picture++; _ = _screen?.Want(false); }

    // A message is sound only, and a call with no sound has no picture either.
    private void Dark() { _picture++; if (_camera is { Wanted: true } c) _ = c.Want(false); if (_screen is { Wanted: true } s) _ = s.Want(false); }

    private void NewCamera(bool video)
    {
        _ = _camera?.End();
        _ = _screen?.End();
        (_camera, _screen, _sight, _began, _identity, _sees, _silicons) = (null, null, null, video, "", false, []);
        _asked.Clear();
        _picture++;
        if (_screens is not null)
        {
            var shown = _screen = new CallCamera(_screens, null);
            shown.Changed += () => { if (_screen == shown) Changed?.Invoke(); };
            shown.Failed += _ => { if (_screen == shown) Set(u => u with { Trouble = CameraTrouble.NotShared }); };
        }
        if (_cameras is null) return;
        var c = _camera = new CallCamera(_cameras, _hub.Prefs["camera"].Text);
        c.Changed += () => { if (_camera == c) Changed?.Invoke(); };
        c.Failed += t => { if (_camera == c) Set(u => u with { Trouble = t }); };
        c.Chosen += id => _hub.Prefs["camera"] = id;
        if (video) _ = c.Want(true);
    }

    // The voice is out, or can't be: only now may the camera start.
    private void Attach()
    {
        if (_audio.Sight is not { } s || s == _sight) return;
        _sight = s;
        s.Changed += () => { if (_sight == s) LookAround(); };
        if (_camera is { } c) _ = c.Joined(s);
        if (_screen is { } shown) _ = shown.Joined(s.Screen);
        LookAround();
    }

    private void LookAround()
    {
        if (!Busy) return;
        // Somebody's camera may come before Ring's word of who they are.
        foreach (var id in _sight!.On.Keys) if (Now!.Others.All(o => o.Identity != id) && _asked.Add(id)) _ = Look(_gen);
        Changed?.Invoke();
    }

    private void SightLost() { _sight = null; _camera?.Left(); _screen?.Left(); }

    public void RingIn(Ringing r)
    {
        if (r.RingId.Length == 0 || (Busy && Now!.RingId == r.RingId)) return;
        var was = Rings.FirstOrDefault(x => x.RingId == r.RingId);
        if (was is not null) Rings.Remove(was);
        Rings.Add(r);
        Changed?.Invoke();
        // Said again as others are rung, or as it becomes a video call.
        if (was is not null) { if (was.Video != r.Video && Heard(r)) Rang?.Invoke(r); return; }
        // Ring stops a ring after a minute and says so; it goes by itself too, in case that word is lost.
        Expire(r);
        if (Heard(r)) { _audio.Tone("ring"); Rang?.Invoke(r); }
    }

    private async void Expire(Ringing r)
    {
        var stop = _expiry[r.RingId] = new CancellationTokenSource();
        var ms = Math.Min(r.ExpiresInMs is > 0 and { } n ? n : 60_000, 120_000) + 3000;
        try { await Task.Delay(ms, stop.Token); RingGone(r.RingId); } catch (OperationCanceledException) { }
    }

    public void RingGone(string ringid)
    {
        if (_expiry.Remove(ringid, out var t)) t.Cancel();
        // One that made no sound ends none: another tone may be playing.
        var heard = RingsHere;
        if (Rings.RemoveAll(r => r.RingId == ringid) == 0) return;
        if (heard && !RingsHere) _audio.Tone(null);
        RingStopped?.Invoke(ringid);
        Changed?.Invoke();
    }

    public void Decline(string ringid)
    {
        var was = Rings.FirstOrDefault(r => r.RingId == ringid);
        RingGone(ringid);
        _ = Quietly((was?.By ?? _front).Api.Post($"/api/calls/{ringid.Enc()}/decline", J.Obj(("invitation", was?.Invitation))));
    }

    private static async Task Quietly(Task<J> t) { try { await t; } catch (ApiError) { } }

    /// <summary>Answers a call ringing here, with their camera or without; a call that is on ends.</summary>
    public void Answer(string ringid, bool video = false) => Agreed(Rings.FirstOrDefault(r => r.RingId == ringid)?.By ?? _front, by =>
    {
        // It may have stopped ringing while the notice was read.
        if (Rings.FirstOrDefault(r => r.RingId == ringid) is not { } r) return;
        RingGone(ringid);
        if (Busy) HangUp();
        _invitation = r.Invitation;
        Begin(new CallNow(null, r.From.Label, r.From, r.Group) { By = by, Incoming = true, RingId = ringid, Phase = CallPhase.Joining, Words = "Joining…" },
            () => by.Api.Post($"/api/calls/{ringid.Enc()}/answer", Me(by, ("invitation", r.Invitation))), video);
    }, answers: true);

    // ---------- the notice ----------

    private void Agreed(Hub by, Action<Hub> then, bool answers = false)
    {
        if (Agreed(by)) { then(by); return; }
        (Waiting, _waits, Answers) = (() => then(by), by, answers);
        Changed?.Invoke();
    }

    /// <summary>The notice is up because they picked up, and the call rings on meanwhile.</summary>
    public bool Answers { get; private set; }
    public void Agree() { if (Waiting is not { } then) return; Notice.Agree(); (Waiting, _waits) = (null, null); Changed?.Invoke(); then(); }
    public void NotNow() { (Waiting, _waits) = (null, null); Changed?.Invoke(); }

    // ---------- calls placed ----------

    /// <summary>Calls the chat: a silicon here, or the people of a chat, one or several. One call at a time.</summary>
    public void Place(string key, string title, Who who, bool group, bool video = false)
    {
        if (Busy || Waiting is not null) { Changed?.Invoke(); return; }
        // One goes on there already: onto that one, rather than ringing everybody again.
        if (Going(key) is { } on) { Join(on, title, who, video); return; }
        Agreed(_front, by =>
        {
            if (Busy) return;
            var at = Chat.PathOf(key);
            var callKey = Guid.NewGuid().ToString();
            _invitation = null;
            var people = !key.StartsWith("s:", StringComparison.Ordinal);
            Begin(new CallNow(key, title, who, group) { By = by }, async () =>
            {
                if (!(await What(by, key)).B("available"))
                    throw new ApiError(409, "ring_unavailable", by.Repo.Me?.ViaInterface == true
                        ? "Calling needs Silicon Ring. Sign out and in again, and allow Silicon Ring when Silicon Accounts asks." : "Calling from Beetle isn’t set up here.");
                // A group is rung one person after another while this waits (server/routes-chat.js).
                if (people) _placing = ($"{at}/call/stop", callKey);
                try { return await by.Api.Request("POST", $"{at}/call", video ? Me(by, ("key", callKey), ("video", true)) : Me(by, ("key", callKey)), default, people ? 180 : 45); }
                finally { if (_placing?.Key == callKey) _placing = null; }
            }, video);
        });
    }

    /// <summary>Joins a call that goes on in a group without them. Nobody is rung.</summary>
    public void Join(GroupCall c, string title, Who who, bool video = false)
    {
        if (Busy || Waiting is not null) { Changed?.Invoke(); return; }
        Agreed(c.By ?? _front, by =>
        {
            if (Busy) return;
            RingGone(c.RingId);
            _invitation = null;
            Begin(new CallNow(c.Key, title, who, true) { By = by, RingId = c.RingId, Phase = CallPhase.Joining, Words = "Joining…" }, () => by.Api.Post($"/api/calls/{c.RingId.Enc()}/join", Me(by)), video);
        });
    }

    private bool Alive(int g) => g == _gen && Busy;

    private async void Begin(CallNow ui, Func<Task<J>> ask, bool video = false)
    {
        var g = ++_gen;
        var by = ui.By ?? _front;
        _call = null; _me = null; _rejoining = _lost = _saidOn = false; _tries = 0; Voice = false;
        _title = ui is { Group: true, Key: not null } ? null : new CallTitle(ui.Who, ui.Title, ui.Group);
        _coming = []; _added.Clear();
        Now = ui;
        NewCamera(video);
        Changed?.Invoke();
        J j;
        try { j = await ask(); }
        catch (ApiError e) { if (g == _gen) Finish(Said(e), true); return; }
        var placed = new RingCall(j["call"]);
        // Hung up while Ring was asked: the call it made is left at once.
        if (!Alive(g)) { if (placed.RingId.Length > 0) await Quietly(by.Api.Post($"/api/calls/{placed.RingId.Enc()}/leave")); return; }
        // Moved here: as it was on the other device, muted, and with their camera on.
        if (j["handoff"].IsObject)
        {
            if (j["handoff"].B("muted")) Set(u => u with { Muted = true });
            if (j["handoff"].B("camera")) { _began = true; _ = _camera?.Want(true); }
        }
        Granted(new MediaGrant(j["media"]));
        Show(placed);
        var missed = j["notRung"].Items.Select(x => x.Said("name") ?? x.S("id")).Where(x => x.Length > 0).ToList();
        if (missed.Count > 0) Set(u => u with { Note = $"Couldn’t ring {NamesOf(missed)}." });
        _ = Watch(g);
        if (j["media"].IsObject) await Join(g, new MediaGrant(j["media"])); else await Rejoin(g);
    }

    // The newest one counts: what it says of silicons can be another thing than the one before it said.
    private MediaGrant Granted(MediaGrant m) { (_identity, _sees) = (m.Identity, m.Sees); return m; }

    private async Task Watch(int g)
    {
        while (Alive(g))
        {
            await Task.Delay(Beat);
            if (Alive(g)) await Look(g);
            if (Alive(g) && Now!.Phase == CallPhase.On && DateTimeOffset.UtcNow - _looked > TimeSpan.FromSeconds(20)) await FindPlaces();
        }
    }

    private const string NoMic = "Nobody can hear you: Windows has no microphone for Beetle.";

    private async Task Join(int g, MediaGrant grant)
    {
        bool mic;
        try { mic = await _audio.Join(grant, Now?.Muted == true); }
        catch (Exception e) when (e is not OutOfMemoryException) { if (Alive(g)) await Rejoin(g); return; }
        if (!Alive(g)) { if (!Busy) await _audio.Leave(); return; }
        _joinedAt = DateTimeOffset.UtcNow;
        Set(u => u with { Joined = true, MicOff = !mic, Note = mic ? u.Note : NoMic });
        _looked = default;
        if (_call is { } c) Show(c);
        Attach();
    }

    /// <summary>A dropped connection is joined again with a new grant from Ring: three tries, then it says so.</summary>
    private async Task Rejoin(int g)
    {
        if (_call is not { } c || !Alive(g) || _rejoining) return;
        if (DateTimeOffset.UtcNow - _joinedAt > TimeSpan.FromSeconds(20)) _tries = 0;
        _rejoining = true;
        SightLost();
        Set(u => u with { Joined = false });
        var ok = false;
        while (Alive(g) && !ok && _tries < 3)
        {
            _tries++;
            Set(u => u with { Note = "The connection dropped. Joining again…" });
            await Task.Delay(800 * _tries);
            if (!Alive(g)) break;
            try
            {
                var j = await _hub.Api.Post($"/api/calls/{c.RingId.Enc()}/media", Me(_hub));
                // Hung up, or on another call by now: the microphone is not this one's any more.
                if (!Alive(g)) break;
                if (j["media"].IsObject) { var grant = Granted(new MediaGrant(j["media"])); var mic = await _audio.Join(grant, Now?.Muted == true); Set(u => u with { MicOff = !mic }); ok = true; }
            }
            // It is on another device now, and stays there.
            catch (ApiError e) when (e.Code == "call_moved") { if (Alive(g)) Finish(e.Body["error"]["details"].Said("device") is { } d ? $"Moved to {d}" : "Moved to another device", true); break; }
            catch (Exception e) when (e is not OutOfMemoryException) { }
        }
        _rejoining = false;
        if (!Alive(g)) { if (!Busy) await _audio.Leave(); return; }
        if (ok) { _joinedAt = DateTimeOffset.UtcNow; Set(u => u with { Joined = true, Note = u.MicOff ? NoMic : null }); }
        else { _lost = true; Dark(); Set(u => u with { Note = "The audio could not be joined. Hang up and call again." }); }
        if (_call is { } now) Show(now);
        if (ok) Attach();
    }

    private async Task Look(int g)
    {
        if (_call is not { } c) return;
        var n = _answers;
        try
        {
            var j = await _hub.Api.Get($"/api/calls/{c.RingId.Enc()}");
            if (!Alive(g) || n != _answers) return;
            if (j["call"].IsObject) Show(new RingCall(j["call"]));
        }
        catch (ApiError e) { if (Alive(g) && e.Status is 404 or 403) Finish("Call ended", true); }
    }

    private void Show(RingCall c)
    {
        _call = c;
        if (Now is not { Over: false } ui) return;
        _me ??= c.MeAmong(_hub.Repo.MyId, ui.Incoming, _invitation);
        var mine = _me?.Key ?? "";
        // Not a hanging up of theirs, so it is said.
        if (c.WasRemoved(mine)) { Finish("You were removed from the call", true); return; }
        var (people, name) = c.Seated(mine, _coming, _title);
        List<string> there = [.. c.There(), .. _coming.Select(w => w.Id)];
        // Said again every second and a half: only what is another is a change.
        if (people.SequenceEqual(ui.People)) people = ui.People;
        if (there.SequenceEqual(ui.There)) there = ui.There;
        Set(u => (name is null ? u : u with { Who = name.Who, Title = name.Title, Group = name.Group }) with { People = people, There = there });
        ui = Now!;
        var me = _sight?.Me is { Length: > 0 } known ? known : _identity;
        var others = c.State == "active" ? c.Others(me) : [];
        if (!others.SequenceEqual(ui.Others)) { Set(u => u with { Others = others }); ui = Now!; }
        var company = c.Company(me);
        _silicons = company.Where(w => w.IsSilicon).Select(w => w.Label).ToList();
        // Only silicons, and they don't see: a camera would be on for nobody, without a button to turn it off.
        var unseen = !_sees && company.Count > 0 && company.All(w => w.IsSilicon);
        if (c.State == "voicemail") Dark(); else if (unseen && _camera is { Wanted: true } cam) _ = cam.Want(false);
        var films = _cameras is not null && !_lost && ui.Joined && c.State != "voicemail" && c.Video is not null && !unseen && (_began || others.Any(o => _sees || !o.Who.IsSilicon));
        var shares = Sharing || (films && _screens is not null && c.State == "active" && _hub.Repo.Features.ShareScreen);
        if (films != ui.Films || shares != ui.Shares) { Set(u => u with { Films = films, Shares = shares }); ui = Now!; }
        switch (c.State)
        {
            case "ringing": Set(u => u with { RingId = c.RingId, Phase = CallPhase.Ringing, Words = "Ringing…" }); break;
            case "active":
                // Nobody is told they are on the call before they can be heard on it.
                var on = _lost || ui.Joined;
                Set(u => u with
                {
                    RingId = c.RingId, Phase = on ? CallPhase.On : CallPhase.Joining, Words = _lost ? "No audio" : ui.Joined ? "On the call" : "Joining…",
                    AnsweredAt = When.Parse(c.AnsweredAt) ?? u.AnsweredAt ?? DateTimeOffset.UtcNow,
                });
                if (on && !_lost && !_saidOn) { _saidOn = true; if (!RingsHere) _audio.Tone("connected"); }
                break;
            case "voicemail":
                var one = ui.Group ? c.Invitations.FirstOrDefault()?.To?.Name : null;
                Set(u => u with { RingId = c.RingId, Phase = CallPhase.Voicemail, Words = $"{one ?? ui.Title} didn’t pick up. Leave a message after the tone, then hang up." });
                break;
            default: Finish(EndOf(c), true); return;
        }
        HeardBack(c);
        if (RingsHere) return;
        if (Now?.Phase == CallPhase.Ringing) _audio.Tone("ringback"); else if (!_saidOn) _audio.Tone(null);
    }

    // ---------- who comes to it, and who leaves (Adding.cs) ----------

    /// <summary>Ring lets whoever is on a call add to it: while it is on, and while it still rings for the one who placed it.</summary>
    public bool MayAdd => Now is { } n && n.Stands() && _hub.Repo.Features.AddToCall;
    /// <summary>Whether this one can be taken off the call from here, or no longer rung.</summary>
    public bool MayRemove(Face f) => f.May && Now is { } n && n.Stands() && _hub.Repo.Features.RemoveFromCall;

    /// <summary>Rings them into the call. They show as being rung at once, and go again if they can't be.</summary>
    public async void Add(IReadOnlyList<Who> who)
    {
        // Somebody else on the call may have added them while they were being picked.
        who = [.. who.Where(w => Now?.There.Contains(w.Id) != true)];
        if (!MayAdd || who.Count == 0) return;
        var (g, id) = (_gen, Now!.RingId!);
        _coming = [.. _coming, .. who];
        Again();
        J got;
        try { got = await Ring(who, id, g); }
        catch (ApiError e)
        {
            if (!Alive(g)) return;
            _coming = [.. _coming.Except(who)];
            Again();
            Mention(e.Saying);
            return;
        }
        if (!Alive(g)) return;
        _coming = [.. _coming.Except(who)];
        _answers++;
        var call = new RingCall(got["call"]);
        var missed = call.Missed(got.List("notRung", x => new NotRung(x)));
        foreach (var (invitation, w) in call.Rung(who, missed)) _added[invitation] = w;
        if (call.RingId.Length > 0) Show(call); else Again();
        if (Adding.NotRungWords(missed) is { } words) Mention(words);
    }

    private async Task<J> Ring(IReadOnlyList<Who> who, string ringid, int g)
    {
        var ask = J.Obj(("to", J.Texts(who.Select(w => w.Id))), ("key", Guid.NewGuid().ToString()));
        for (var tries = 1; ; tries++)
        {
            try { return await _hub.Api.Request("POST", $"/api/calls/{ringid.Enc()}/invite", ask, default, 90); }
            // Lost on the way: asked again with the same key, so nobody is rung twice.
            catch (ApiError e) when (e.Offline && tries < 3 && Alive(g)) { await Task.Delay(1000 * tries); }
        }
    }

    /// <summary>Takes them off the call, or stops ringing them. They can be added again.</summary>
    public async void Remove(Face f)
    {
        if (!MayRemove(f)) return;
        var (g, id) = (_gen, Now!.RingId!);
        try
        {
            var got = await _hub.Api.Post($"/api/calls/{id.Enc()}/remove", J.Obj(("to", f.Who.Id)));
            if (!Alive(g)) return;
            _answers++;
            if (got["call"].IsObject) Show(new RingCall(got["call"]));
            Mention(f.On ? $"{f.Who.Label} was removed from the call." : $"Stopped ringing {f.Who.Label}.");
        }
        catch (ApiError e)
        {
            if (!Alive(g)) return;
            Mention(e.Saying);
            await Look(g);                  // they may have picked up, or left, meanwhile
        }
    }

    private void Again() { if (_call is { } c) Show(c); }

    // Says who of those added from here did not come.
    private void HeardBack(RingCall c)
    {
        if (_added.Count == 0) return;
        var over = c.Over(_added);
        foreach (var s in over) _added.Remove(s.Invitation);
        if (Adding.DidNotCome(over) is { } words) Mention(words);
    }

    // ---------- on the call ----------

    public void Mute(bool on) { if (!Busy) return; Set(u => u with { Muted = on }); _audio.Mute(on); }

    /// <summary>Hangs up while it is on; once it is over, puts it away.</summary>
    public void End() { if (Now is { Over: true }) { Now = null; Changed?.Invoke(); } else HangUp(); }

    private void HangUp()
    {
        if (!Busy) return;
        var (id, by) = (_call?.RingId ?? Now!.RingId, _hub);
        Finish("Call ended", false);
        if (id is not null) _ending = Task.WhenAll(_ending, Quietly(by.Api.Post($"/api/calls/{id.Enc()}/leave")));
        // Still being placed: nobody more is rung (the call it makes is then left, see Begin).
        else if (_placing is { } p) { _placing = null; _ = Quietly(by.Api.Post(p.Stop, J.Obj(("key", p.Key)))); }
    }

    private async void Finish(string words, bool byOthers)
    {
        if (!Busy) return;
        var g = _gen;
        var was = Now!;
        Now = was with { Phase = CallPhase.Over, Words = words, Note = null, Joined = false, Sending = null, Films = false, Shares = false, Trouble = null };
        Voice = false;
        if (was is { Joined: true, AnsweredAt: { } since }) _hub.Measure.Call(was.Films && _camera?.Wanted == true, DateTimeOffset.UtcNow - since, byOthers ? "over" : "left", was.People.Count);
        // The camera first: its light goes off as the call does, whatever the room still has to do.
        _sight = null;
        _ending = Task.WhenAll(_ending, _camera?.End() ?? Task.CompletedTask, _screen?.End() ?? Task.CompletedTask);
        if (!RingsHere) _audio.Tone(was.Joined ? "ended" : null);
        Changed?.Invoke();
        await _audio.Leave();
        await Task.Delay(byOthers ? 3000 : 1400);
        if (g == _gen && Now is { Over: true }) { Now = null; Changed?.Invoke(); }
    }

    private Task _ending = Task.CompletedTask;
    /// <summary>For when Beetle ends: the call is left and the camera is off once this has finished.</summary>
    public Task Close() { HangUp(); return _ending; }

    private void Set(Func<CallNow, CallNow> how)
    {
        if (!Busy) return;
        var next = how(Now!);
        if (next == Now) return;
        Now = next;
        Changed?.Invoke();
    }

    // ---------- words ----------

    public static string EndOf(RingCall c)
    {
        // Nobody picking up a call of several ends it as its last ring did.
        if (c.Invitations.Count > 1 && c.AnsweredAt is null && c.EndReason is "declined" or "missed" or "busy") return "No one picked up";
        return c.EndReason switch
        {
            "cancelled" => "Call cancelled", "declined" => "Declined", "missed" => "No answer", "busy" => "Busy",
            "failed" => "The call didn’t go through. Please try again.", "server_restart" => "The call was cut off on our side. Please call again.", _ => "Call ended",
        };
    }

    public static string NamesOf(IReadOnlyList<string> n) => n.Count < 4 ? Words.Listed(n) : $"{n[0]}, {n[1]} and {n.Count - 2} others";

    public static string WordsFor(Ringing r)
    {
        if (!r.Group) return r.From.IsSilicon ? "Silicon calling…" : r.Video ? "Video call" : "Calling…";
        var kind = r.Video ? "Group video call" : "Group call";
        return r.Others.Count == 0 ? kind : $"{kind} with {NamesOf(r.Others.Select(o => o.Id.StartsWith("c:", StringComparison.Ordinal) ? o.FirstName : o.Label).ToList())}";
    }

    private static string Said(ApiError e) => e.Code is "invitation_not_ringing" or "call_ended" ? "The call ended" : e.Code == "invitation_expired" || e.Status == 410 ? "Missed call" : e.Saying;
}
