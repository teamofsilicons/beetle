namespace Beetle.Core;

/// <summary>A call's audio: Silicon Ring's room, the microphone and the speakers. The app has the real one.</summary>
public interface ICallAudio
{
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

public sealed record Face(Who Who, bool On);

/// <summary>The call on this PC, as its window shows it.</summary>
public sealed record CallNow(string? Key, string Title, Who Who, bool Group)
{
    public bool Incoming { get; init; }
    public string? RingId { get; init; }
    public CallPhase Phase { get; init; } = CallPhase.Starting;
    public string Words { get; init; } = "Calling…";
    public DateTimeOffset? AnsweredAt { get; init; }
    public bool Joined { get; init; }
    public bool Muted { get; init; }
    public bool MicOff { get; init; }
    public string? Note { get; init; }
    public string? Heard { get; init; }
    public List<Face> People { get; init; } = [];
    public bool Over => Phase == CallPhase.Over;
}

/// <summary>
/// Silicon Ring calls from Beetle: placing one to a silicon, a person or a group, answering one, its
/// audio, and ending it. Beetle passes each request on to Ring; Ring says how the call goes, read every
/// second and a half while it is on.
/// </summary>
public sealed class Calls
{
    private readonly Hub _hub;
    private readonly ICallAudio _audio;
    private readonly Dictionary<string, CancellationTokenSource> _expiry = [];
    private int _gen, _seq, _tries;
    private RingCall? _call;
    private RingAccount? _me;
    private string? _invitation;
    private bool _rejoining, _lost, _saidOn;
    private DateTimeOffset _joinedAt;
    private (string Stop, string Key)? _placing;

    public CallNow? Now { get; private set; }
    /// <summary>Calls ringing this carbon now, newest last.</summary>
    public List<Ringing> Rings { get; } = [];
    /// <summary>What waits for the carbon to agree to the recording notice (asked once, before the first call).</summary>
    public Action? Waiting { get; private set; }
    public bool Voice { get; private set; }
    public bool Busy => Now is { Over: false };
    public TimeSpan Beat { get; set; } = TimeSpan.FromSeconds(1.5);

    /// <summary>Which of the carbon's Beetles this is, and what they call it: Beetle keeps track of who has a call.</summary>
    public string Client => _hub.Repo.Tab;
    public string Device { get; init; } = Environment.MachineName;
    private List<OnCall> _on = [];
    /// <summary>A call the carbon is on somewhere else, that could be moved here.</summary>
    public OnCall? Elsewhere => Busy ? null : _on.FirstOrDefault(c => c.Client != Client);
    /// <summary>Silicon Ring's own app is here and rings: Beetle shows a call and stays quiet.</summary>
    public bool RingRings { get; private set; }

    public event Action? Changed;
    /// <summary>A call started ringing here (for the notification and the incoming window).</summary>
    public event Action<Ringing>? Rang;
    public event Action<string>? RingStopped;

    public Calls(Hub hub, ICallAudio audio)
    {
        _hub = hub;
        _audio = audio;
        audio.Lost += () => _ = Rejoin(_gen);
        audio.Speaking += on => { if (Voice != on) { Voice = on; Changed?.Invoke(); } };
        hub.Repo.Fed += OnFeed;
        hub.Repo.SignedOut += () => { if (Busy) HangUp(); foreach (var r in Rings.ToList()) RingGone(r.RingId); };
    }

    // ---------- calls coming in ----------

    private void OnFeed(J ev)
    {
        switch (ev.Type)
        {
            case "calls":
                var list = ev.List("ringing", x => new Ringing(x));
                foreach (var r in Rings.Where(r => list.All(x => x.RingId != r.RingId)).ToList()) RingGone(r.RingId);
                foreach (var r in list) RingIn(r);
                if (ev["on"].IsArray) On(ev);
                break;
            case "call.on": On(ev); break;
            case "call.ring" when ev["call"].IsObject: RingIn(new Ringing(ev["call"])); break;
            case "call.gone" when ev.So("ringid") is { } id: RingGone(id); break;
            // Only the audio is let go of: leaving the call would end it for the carbon where it is now.
            case "call.moved" when ev.So("ringid") is { } id && id == Now?.RingId && Busy && ev.So("client") != Client: Finish(ev.Said("device") is { } d ? $"Moved to {d}" : "Moved to another device", true); break;
        }
    }

    private void On(J ev) { _on = ev.List("on", x => new OnCall(x)).Where(c => c.RingId.Length > 0).ToList(); Changed?.Invoke(); }

    private J Me(params (string, J?)[] more) => J.Obj([("client", Client), ("name", Device), .. more]);

    /// <summary>Asked at the start and when Ring's app comes or goes: one of the two rings, not both.</summary>
    public async Task WhoRings(bool ringApp)
    {
        try { RingRings = (await _hub.Api.Get($"/api/calls/rings?platform=windows&ring_app={(ringApp ? "true" : "false")}")).S("by") == "ring"; }
        catch (ApiError e) { RingRings = ringApp && e.Status != 404; }
    }

    /// <summary>The call goes on here, and the other device lets go of it.</summary>
    public void MoveHere(OnCall c) => Agreed(() =>
    {
        if (Busy) return;
        _invitation = null;
        Begin(new CallNow(null, c.With.Label, c.With, c.Group) { RingId = c.RingId, Phase = CallPhase.Joining, Words = "Moving here…" }, async () =>
        {
            var media = await _hub.Api.Post($"/api/calls/{c.RingId.Enc()}/media", Me(("take", true)));
            var call = await _hub.Api.Get($"/api/calls/{c.RingId.Enc()}?after=0");
            return J.Obj(("call", call["call"]), ("media", media["media"]));
        });
    });

    public void RingIn(Ringing r)
    {
        if (r.RingId.Length == 0 || (Busy && Now!.RingId == r.RingId)) return;
        var known = Rings.RemoveAll(x => x.RingId == r.RingId) > 0;
        Rings.Add(r);
        Changed?.Invoke();
        if (known) return;
        if (!_hub.Prefs.On("ring_here", true)) return;
        if (!RingRings) { _audio.Tone("ring"); Rang?.Invoke(r); }
        // Ring stops a ring after a minute and says so; it goes by itself too, in case that word is lost.
        Expire(r);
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
        if (Rings.RemoveAll(r => r.RingId == ringid) == 0) return;
        if (Rings.Count == 0) _audio.Tone(null);
        RingStopped?.Invoke(ringid);
        Changed?.Invoke();
    }

    public void Decline(string ringid)
    {
        var inv = Rings.FirstOrDefault(r => r.RingId == ringid)?.Invitation;
        RingGone(ringid);
        _ = Quietly(_hub.Api.Post($"/api/calls/{ringid.Enc()}/decline", J.Obj(("invitation", inv))));
    }

    private static async Task Quietly(Task<J> t) { try { await t; } catch (ApiError) { } }

    /// <summary>Answers a call ringing here; a call that is on ends.</summary>
    public void Answer(string ringid) => Agreed(() =>
    {
        // It may have stopped ringing while the notice was read.
        if (Rings.FirstOrDefault(r => r.RingId == ringid) is not { } r) return;
        RingGone(ringid);
        if (Busy) HangUp();
        _invitation = r.Invitation;
        Begin(new CallNow(null, r.From.Label, r.From, r.Group) { Incoming = true, RingId = ringid, Phase = CallPhase.Joining, Words = "Joining…" },
            () => _hub.Api.Post($"/api/calls/{ringid.Enc()}/answer", Me(("invitation", r.Invitation))));
    });

    // ---------- the recording notice ----------

    private void Agreed(Action then)
    {
        if (_hub.Prefs.On("recording_consent")) { then(); return; }
        Waiting = then;
        Changed?.Invoke();
    }

    public void Agree() { _hub.Prefs["recording_consent"] = true; var then = Waiting; Waiting = null; Changed?.Invoke(); then?.Invoke(); }
    public void NotNow() { Waiting = null; Changed?.Invoke(); }

    // ---------- calls placed ----------

    /// <summary>Calls the chat: a silicon here, or the people of a chat, one or several. One call at a time.</summary>
    public void Place(string key, string title, Who who, bool group)
    {
        if (Busy || Waiting is not null) { Changed?.Invoke(); return; }
        Agreed(() =>
        {
            if (Busy) return;
            var at = Chat.PathOf(key);
            var callKey = Guid.NewGuid().ToString();
            _invitation = null;
            var people = !key.StartsWith("s:", StringComparison.Ordinal);
            Begin(new CallNow(key, title, who, group), async () =>
            {
                if (!(await _hub.Api.Get($"{at}/call")).B("available"))
                    throw new ApiError(409, "ring_unavailable", _hub.Repo.Me?.ViaInterface == true
                        ? "Calling needs Silicon Ring. Sign out and in again, and allow Silicon Ring when Silicon Accounts asks." : "Calling from Beetle isn’t set up here.");
                // A group is rung one person after another while this waits (server/routes-chat.js).
                if (people) _placing = ($"{at}/call/stop", callKey);
                try { return await _hub.Api.Request("POST", $"{at}/call", Me(("key", callKey)), default, people ? 180 : 45); }
                finally { if (_placing?.Key == callKey) _placing = null; }
            });
        });
    }

    private bool Alive(int g) => g == _gen && Busy;

    private async void Begin(CallNow ui, Func<Task<J>> ask)
    {
        var g = ++_gen;
        _call = null; _seq = 0; _me = null; _rejoining = _lost = _saidOn = false; _tries = 0; Voice = false;
        Now = ui;
        Changed?.Invoke();
        J j;
        try { j = await ask(); }
        catch (ApiError e) { if (g == _gen) Finish(Said(e), true); return; }
        var placed = new RingCall(j["call"]);
        // Hung up while Ring was asked: the call it made is left at once.
        if (!Alive(g)) { if (placed.RingId.Length > 0) await Quietly(_hub.Api.Post($"/api/calls/{placed.RingId.Enc()}/leave")); return; }
        Show(placed);
        var missed = j["notRung"].Items.Select(x => x.Said("name") ?? x.S("id")).Where(x => x.Length > 0).ToList();
        if (missed.Count > 0) Set(u => u with { Note = $"Couldn’t ring {NamesOf(missed)}." });
        _ = Watch(g);
        if (j["media"].IsObject) await Join(g, new MediaGrant(j["media"])); else await Rejoin(g);
    }

    private async Task Watch(int g) { while (Alive(g)) { await Task.Delay(Beat); if (Alive(g)) await Look(g); } }

    private async Task Join(int g, MediaGrant grant)
    {
        bool mic;
        try { mic = await _audio.Join(grant, Now?.Muted == true); }
        catch (Exception e) when (e is not OutOfMemoryException) { if (Alive(g)) await Rejoin(g); return; }
        if (!Alive(g)) { if (!Busy) await _audio.Leave(); return; }
        _joinedAt = DateTimeOffset.UtcNow;
        Set(u => u with { Joined = true, MicOff = !mic, Note = mic ? u.Note : "Nobody can hear you: Windows has no microphone for Beetle." });
        if (_call is { } c) Show(c);
    }

    /// <summary>A dropped connection is joined again with a new grant from Ring: three tries, then it says so.</summary>
    private async Task Rejoin(int g)
    {
        if (_call is not { } c || !Alive(g) || _rejoining) return;
        if (DateTimeOffset.UtcNow - _joinedAt > TimeSpan.FromSeconds(20)) _tries = 0;
        _rejoining = true;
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
                var j = await _hub.Api.Post($"/api/calls/{c.RingId.Enc()}/media", Me());
                if (j["media"].IsObject) { var mic = await _audio.Join(new MediaGrant(j["media"]), Now?.Muted == true); Set(u => u with { MicOff = !mic }); ok = true; }
            }
            // It is on another device now, and stays there.
            catch (ApiError e) when (e.Code == "call_moved") { if (Alive(g)) Finish(e.Body["error"]["details"].Said("device") is { } d ? $"Moved to {d}" : "Moved to another device", true); break; }
            catch (Exception e) when (e is not OutOfMemoryException) { }
        }
        _rejoining = false;
        if (!Alive(g)) { if (!Busy) await _audio.Leave(); return; }
        if (ok) { _joinedAt = DateTimeOffset.UtcNow; Set(u => u with { Joined = true, Note = null }); }
        else { _lost = true; Set(u => u with { Note = "The audio could not be joined. Hang up and call again." }); }
        if (_call is { } now) Show(now);
    }

    private async Task Look(int g)
    {
        if (_call is not { } c) return;
        try
        {
            var j = await _hub.Api.Get($"/api/calls/{c.RingId.Enc()}?after={_seq}");
            if (!Alive(g)) return;
            string? heard = null;
            foreach (var e in j["transcript"]["items"].Items)
            {
                _seq = Math.Max(_seq, e.I("seq"));
                if (e.S("kind") == "speech" && e.Said("text") is { } t) heard = e["actor"].Said("display_name") is { } n ? $"{n}: {t}" : t;
            }
            if (j["transcript"].Io("next_after_seq") is { } next) _seq = Math.Max(_seq, next);
            if (heard is not null) Set(u => u with { Heard = heard });
            if (j["call"].IsObject) Show(new RingCall(j["call"]));
        }
        catch (ApiError e) { if (Alive(g) && e.Status is 404 or 403) Finish("Call ended", true); }
    }

    private void Show(RingCall c)
    {
        _call = c;
        if (Now is not { Over: false } ui) return;
        var people = Seat(c, ui);
        switch (c.State)
        {
            case "ringing": Set(u => u with { RingId = c.RingId, Phase = CallPhase.Ringing, Words = "Ringing…", People = people }); break;
            case "active":
                // Nobody is told they are on the call before they can be heard on it.
                var on = _lost || ui.Joined;
                Set(u => u with
                {
                    RingId = c.RingId, Phase = on ? CallPhase.On : CallPhase.Joining, Words = _lost ? "No audio" : ui.Joined ? "On the call" : "Joining…",
                    AnsweredAt = When.Parse(c.AnsweredAt) ?? u.AnsweredAt ?? DateTimeOffset.UtcNow, People = people,
                });
                if (on && !_lost && !_saidOn) { _saidOn = true; _audio.Tone("connected"); }
                break;
            case "voicemail":
                var one = ui.Group ? c.Invitations.FirstOrDefault()?.To?.Name : null;
                Set(u => u with { RingId = c.RingId, Phase = CallPhase.Voicemail, People = people, Words = $"{one ?? ui.Title} didn’t pick up. Leave a message after the tone, then hang up." });
                break;
            default: Finish(EndOf(c), true); return;
        }
        if (Now?.Phase == CallPhase.Ringing) _audio.Tone("ringback"); else if (!_saidOn) _audio.Tone(null);
    }

    /// <summary>Who else is on a call of several: joined, or still rung, in the order they were rung.</summary>
    private List<Face> Seat(RingCall c, CallNow ui)
    {
        if (c.Invitations.Count < 2) return [];
        _me ??= ui.Incoming ? c.Invitations.FirstOrDefault(i => i.Id == _invitation)?.To : c.CreatedBy;
        var seen = new HashSet<string>();
        var o = new List<Face>();
        foreach (var a in new[] { c.CreatedBy }.Concat(c.Invitations.Select(i => i.To)))
        {
            if (a is null || a.Key.Length == 0 || a.Key == _me?.Key || seen.Contains(a.Key)) continue;
            var on = c.Participants.Any(p => p.State == "joined" && p.Account.Key == a.Key);
            if (on || c.Invitations.Any(i => i.State == "ringing" && i.To?.Key == a.Key)) { seen.Add(a.Key); o.Add(new Face(a.Who, on)); }
        }
        return o;
    }

    // ---------- on the call ----------

    public void Mute(bool on) { if (!Busy) return; Set(u => u with { Muted = on }); _audio.Mute(on); }

    /// <summary>Hangs up while it is on; once it is over, puts it away.</summary>
    public void End() { if (Now is { Over: true }) { Now = null; Changed?.Invoke(); } else HangUp(); }

    private void HangUp()
    {
        if (!Busy) return;
        var id = _call?.RingId ?? Now!.RingId;
        Finish("Call ended", false);
        if (id is not null) _ = Quietly(_hub.Api.Post($"/api/calls/{id.Enc()}/leave"));
        // Still being placed: nobody more is rung (the call it makes is then left, see Begin).
        else if (_placing is { } p) { _placing = null; _ = Quietly(_hub.Api.Post(p.Stop, J.Obj(("key", p.Key)))); }
    }

    private async void Finish(string words, bool byOthers)
    {
        if (!Busy) return;
        var g = _gen;
        var was = Now!;
        Now = was with { Phase = CallPhase.Over, Words = words, Note = null, Joined = false };
        Voice = false;
        _audio.Tone(was.Joined ? "ended" : null);
        Changed?.Invoke();
        await _audio.Leave();
        await Task.Delay(byOthers ? 3000 : 1400);
        if (g == _gen && Now is { Over: true }) { Now = null; Changed?.Invoke(); }
    }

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
        if (c.Invitations.Count > 1 && c.AnsweredAt is null && c.EndReason is "declined" or "missed" or "busy" && c.Invitations.Count > 1) return "No one picked up";
        return c.EndReason switch
        {
            "cancelled" => "Call cancelled", "declined" => "Declined", "missed" => "No answer", "busy" => "Busy",
            "failed" => "The call failed", "server_restart" => "The call was cut off", _ => "Call ended",
        };
    }

    public static string NamesOf(IReadOnlyList<string> n) => n.Count < 4 ? Words.Listed(n) : $"{n[0]}, {n[1]} and {n.Count - 2} others";

    public static string WordsFor(Ringing r)
    {
        if (!r.Group) return r.From.IsSilicon ? "Silicon calling…" : "Calling…";
        return r.Others.Count == 0 ? "Group call" : $"Group call with {NamesOf(r.Others.Select(o => o.Id.StartsWith("c:", StringComparison.Ordinal) ? o.FirstName : o.Label).ToList())}";
    }

    private static string Said(ApiError e) => e.Code is "invitation_not_ringing" or "call_ended" ? "The call ended" : e.Code == "invitation_expired" || e.Status == 410 ? "Missed call" : e.Saying;
}
