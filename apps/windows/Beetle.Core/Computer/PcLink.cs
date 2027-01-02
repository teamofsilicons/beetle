namespace Beetle.Core.Computer;

/// <summary>What Windows says about this PC. Only what it tells without asking anyone.</summary>
public interface IPcFacts
{
    string Name { get; }
    string? Model { get; }
    string Os { get; }
    /// <summary>What names this PC and who is logged in to it, also after Beetle was installed anew. Null: it can't be said, or must not be (a test build). It never leaves the PC: see <see cref="PcLink.Machine"/>.</summary>
    string? Machine => null;
    /// <summary>For each part: true, false (Windows was not asked yet) or "denied".</summary>
    J Can { get; }
    J Signals(bool apps);
    Task<bool> Settle(string part);
}

/// <summary>
/// This PC as Beetle knows it: its registration, who may use what, and the line the jobs come over. What
/// is chosen on this PC is what counts. The server's list follows it, and can only ever take away.
/// </summary>
public sealed class PcLink
{
    private readonly Hub _hub;
    private readonly IPcFacts _facts;
    private readonly string _version;
    private readonly int _code;
    private readonly Rules _rules = new();
    private readonly HashSet<string> _choosing = [];
    private readonly List<J> _permits = [];
    private CancellationTokenSource? _run;
    private J _told = J.Null;
    private Task? _reading;
    private bool _again, _switching, _off;

    public Permissions May { get; }
    public Runner Runner { get; }
    public JobLog Log { get; }
    public Folders Folders { get; }

    /// <summary>GET /api/phone for this PC, as last read.</summary>
    public J State { get; private set; } = J.Null;
    /// <summary>The Beetle this PC is signed in to runs no jobs (yet).</summary>
    public bool? Available { get; private set; }
    public bool Connected { get; private set; }

    public event Action? Changed;
    /// <summary>Something a silicon put here: a notification, a question, a request.</summary>
    public event Action<J>? Arrived;
    public event Action<J>? RuleFired;

    public string Device => _hub.Prefs.DeviceId;
    private string At => $"/api/phone/devices/{Device.Enc()}";

    /// <summary>Whose it is: each account has one of its own.</summary>
    public Hub Hub => _hub;

    /// <param name="hub">The account.</param>
    /// <param name="facts">What Windows says of this PC.</param>
    /// <param name="pc">This PC itself.</param>
    /// <param name="folders">What no silicon gets to.</param>
    /// <param name="elevated">Whether Beetle runs as administrator.</param>
    /// <param name="version">This Beetle's version.</param>
    /// <param name="code">The same as a number.</param>
    /// <param name="may">The account's part of who may do what on this PC. Without: the whole of it, for an account that is alone.</param>
    public PcLink(Hub hub, IPcFacts facts, IPc pc, Folders folders, Func<bool> elevated, string version, int code, Permissions? may = null)
    {
        (_hub, _facts, _version, _code, Folders) = (hub, facts, version, code, folders);
        May = may ?? new Permissions(hub.Places, hub.Seal);
        _off = May.Off;
        Log = new JobLog(hub.Places, hub.Session);
        Runner = new Runner(hub.Api, May, new Gate(May, folders, elevated), folders, Log, pc, Device);
        May.Changed += () => { Switched(); Changed?.Invoke(); };
        Runner.Changed += () => Changed?.Invoke();
        if (May.WasTampered) Log.Note("permissions", new Who("", "Beetle"), "reset", "Who may use this PC was changed from outside Beetle, so all that was chosen is gone.");
    }

    // ---------- the line ----------

    public void Start()
    {
        if (_run is not null) return;
        _run = new CancellationTokenSource();
        _ = Keep(_run.Token);
        _ = Listen(_run.Token);
        _ = Clock(_run.Token);
    }

    /// <summary>Signing out, or closing. What silicons run here ends with it.</summary>
    public void Stop()
    {
        Runner.CloseAll();
        _run?.Cancel();
        _run = null;
        Connected = false;
        State = J.Null;
        _told = J.Null;
    }

    /// <summary>Whoever is next at this PC finds nothing allowed, and nothing of what was done here.</summary>
    public void Forget() { Stop(); Runner.Forget(); May.Forget(); _permits.Clear(); }

    public async Task SignOut()
    {
        Forget();
        try { await _hub.Api.Delete(At); } catch (ApiError) { }
    }

    /// <summary>The main switch is one for all accounts: it was pressed in another one, or Beetle said so there.</summary>
    private void Switched()
    {
        if (_off == May.Off) return;
        _off = May.Off;
        if (_switching) return;
        if (_off) Runner.StopAll("Everything was turned off on this PC.");
        if (_run is not null) _ = Reread();
    }

    /// <summary>
    /// This PC in the eyes of one account, so that it stands once under "Your computers" however often Beetle is installed. The account
    /// is part of it: nobody can tell from two of them that they are on one PC, and what names the PC can't be read from it.
    /// </summary>
    public static string? Machine(string? uuid, string? names) => uuid.IsBlank() || names.IsBlank() ? null : Places.Hash($"beetle-machine-1|{uuid}|{names}");

    public J Registration()
    {
        var s = _facts.Signals(May.All().Any(x => x.Parts.ContainsKey(Parts.Apps)) || Allowed(Parts.Apps));
        return J.Obj(("platform", "windows"), ("name", _facts.Name), ("model", _facts.Model), ("os", _facts.Os), ("app", _version), ("app_code", _code), ("tz", s.So("tz")), ("home", Folders.Home), ("machine", Machine(_hub.Session.Current?.Uuid ?? _hub.Repo.Me?.Account?.Uuid, _facts.Machine)), ("phone_asks", May.PhoneAsks),
            ("can", _facts.Can.With("choices", true).With("permits", true)), ("conditions", J.Texts(["time", "between", "wifi", "app", "battery", "charging", "signal", "all", "any", "not"])), ("signals", s), ("battery", s.D("battery")), ("charging", s["charging"].IsBool ? s["charging"] : null), ("wifi", s.So("wifi")));
    }

    /// <summary>Tells Beetle about this PC when something about it changed, and once in a while anyway.</summary>
    public async Task Register(bool anyway = false)
    {
        // How long it has been idle changes all the time: it goes along, and is no reason by itself.
        var now = Registration();
        var gist = now.With("signals", now["signals"].With("idle_s", null).With("volume", null));
        if (!anyway && gist.Equals(_told)) return;
        try { await _hub.Api.Put(At, now); _told = gist; Available ??= true; await Reread(); }
        catch (ApiError e) when (e.Status == 404) { Available = false; Changed?.Invoke(); }
        catch (ApiError) { }
    }

    private async Task Keep(CancellationToken ct)
    {
        for (var n = 0; !ct.IsCancellationRequested; n++)
        {
            await Register(n % 30 == 0);
            try { await Task.Delay(TimeSpan.FromSeconds(_told.IsNull ? 15 : 60), ct); } catch (OperationCanceledException) { return; }
        }
    }

    private async Task Listen(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            while (_told.IsNull && !ct.IsCancellationRequested) try { await Task.Delay(300, ct); } catch (OperationCanceledException) { return; }
            var replaced = false;
            await foreach (var e in _hub.Api.Stream($"{At}/jobs/stream", ct, true))
            {
                switch (e.Type)
                {
                    case Api.Opened: Connected = true; Available = true; Changed?.Invoke(); _ = Reread(); break;
                    case Api.Dropped: Connected = false; Changed?.Invoke(); break;
                    case "access": _ = Reread(); break;
                    case "replaced": replaced = true; break;
                    default: Runner.On(e); break;
                }
                if (replaced) break;
            }
            Connected = false;
            if (ct.IsCancellationRequested || replaced) return;
            // This Beetle has no such line yet: another look now and then.
            Available = false;
            Changed?.Invoke();
            try { await Task.Delay(TimeSpan.FromMinutes(10), ct); } catch (OperationCanceledException) { return; }
        }
    }

    // ---------- who may use what ----------

    /// <summary>
    /// Reads how this PC stands. Beetle answers a change with the whole account's view, where this PC is not told
    /// apart from the others, so every change ends with this. It is done when what was read is newer than the call:
    /// an older answer that comes late must never take back what was just allowed.
    /// </summary>
    public Task Reread()
    {
        _again = true;
        return _reading is { IsCompleted: false } t ? t : _reading = ReadAll();
    }

    private async Task ReadAll()
    {
        while (_again)
        {
            _again = false;
            try { Read(await _hub.Api.Get($"/api/phone?device={Device.Enc()}")); await Inbox(); }
            catch (ApiError) { }
        }
    }

    private J Mine => State["devices"].Items.FirstOrDefault(d => d.B("this")) ?? J.Null;
    /// <summary>This PC's own id, as others name it.</summary>
    public string Target => Mine.S("id");

    private void Read(J state)
    {
        if (!state.IsObject) return;
        State = state;
        if (_switching) { }
        else if (Mine.B("off") && May.OwesOn) _ = Quietly(TellOn());
        else if (Mine.B("off") && !May.Off) May.Off = true;
        else if (!Mine.IsNull && May.Off && !Mine.B("off")) _ = Quietly(_hub.Api.Put($"/api/phone/access/devices/{Target.Enc()}", J.Obj(("on", false), ("from", Device))));
        var here = state["silicons"].Items.ToDictionary(s => s.S("id"), s => s);
        foreach (var (who, parts) in May.All())
            foreach (var part in parts.Keys)
                // Taken back on the web or a phone, or no longer their silicon: it ends here too.
                if (!_choosing.Contains(Key(who, part)) && Lost(here.GetValueOrDefault(who.Id) ?? J.Null, part)) May.Take(who, part);
        foreach (var s in here.Values)
        {
            var who = new Who(s);
            var wrong = new Dictionary<string, string?>();
            foreach (var p in Parts.Here.Where(p => !_choosing.Contains(Key(who, p))))
            {
                var there = There(s, p);
                // Denied here, nobody elsewhere makes it less: Beetle can take away, and never give.
                if (May.Denied(who, p)) { if (there != Choices.Deny) wrong[p] = Choices.Deny; }
                // Allowed as far as Beetle knows, and not on this PC: this PC's word is what counts.
                else if (there is not (null or Choices.Deny) && May.Chosen(who, p) is null) wrong[p] = null;
            }
            if (wrong.Count > 0) _ = Quietly(Tell(who, wrong));
        }
        Changed?.Invoke();
    }

    private static string Key(Who w, string part) => $"{w.Uuid ?? w.Id}|{part}";
    /// <summary>Beetle knows the four choices. One from before knows only yes, no and ask.</summary>
    private static bool Knows(J silicon) => silicon["choices"].IsObject;
    /// <summary>What Beetle has for a part of this PC.</summary>
    private static string? There(J silicon, string part) => Knows(silicon) ? silicon["choices"].So(part) : silicon["access"].S(part) switch { "yes" => Choices.Always, "no" => Choices.Deny, _ => null };
    // Only what it calls denied, or not chosen. What it says nothing of stays.
    private static bool Lost(J silicon, string part) => (!Knows(silicon) || silicon["choices"].Has(part)) && There(silicon, part) is null or Choices.Deny;

    private J Row(Who w) => State["silicons"].Items.FirstOrDefault(s => s.S("id") == w.Id) ?? J.Null;
    private bool Allowed(string part) => State["silicons"].Items.Any(s => There(s, part) is not (null or Choices.Deny));
    /// <summary>What was chosen for a silicon and a part, or null: then it asks the first time. The parts that phones have too are kept by Beetle.</summary>
    public string? ChoiceOf(Who silicon, string part)
    {
        silicon = Known(silicon);
        var there = There(Row(silicon), part);
        if (!Parts.Here.Contains(part)) return there;
        return May.Denied(silicon, part) ? Choices.Deny : May.Chosen(silicon, part) is { } g ? Choices.Of(g) : there == Choices.Deny ? there : null;
    }
    public bool Allowed(Who silicon, string part) => ChoiceOf(silicon, part) is not (null or Choices.Deny);
    /// <summary>Whether "Ask each time" can be chosen: a Beetle from before the choices has it only for what a computer alone allows.</summary>
    public bool CanAsk(Who silicon, string part) => Parts.Asks(part) && (Parts.Here.Contains(part) || Knows(Row(Known(silicon))));
    public IReadOnlyList<J> Silicons => State["silicons"].Items;
    public IReadOnlyList<J> Requests => State["requests"].Items.Where(q => q["source"].S("id") == "" || q["source"].S("id") == Target).ToList();
    /// <summary>What this PC has, in the order the page shows it.</summary>
    public IReadOnlyList<string> Offers => [.. Parts.Here, Parts.Apps, "notify", "triggers", "wifi", "widgets"];

    private string HandleOf(Who w) => State["silicons"].Items.FirstOrDefault(s => s.S("id") == w.Id)?.S("handle").OrNull() ?? (w.Id.StartsWith("si:", StringComparison.Ordinal) ? w.Id[3..] : w.Id);

    /// <summary>What is allowed goes by a silicon's permanent id, never by a name another one could get later.</summary>
    private Who Known(Who w) => w.Uuid is null && State["silicons"].Items.FirstOrDefault(s => s.S("id") == w.Id) is { } s ? new Who(s) : w;

    /// <summary>Tells Beetle what was chosen here, in the words it knows.</summary>
    private Task<J> Tell(Who silicon, IReadOnlyDictionary<string, string?> choices, Grant? grant = null)
    {
        var body = J.Obj(("from", Device));
        if (Knows(Row(silicon)) && grant?.Level != Level.Folders) body = body.With("target", Target).With("choices", J.Obj(choices.Select(c => KeyValuePair.Create(c.Key, (J?)c.Value ?? J.Null))));
        else
        {
            // A part that this Beetle cannot ask about is not opened by "ask".
            foreach (var (part, choice) in choices) body = body.With(part, choice switch { Choices.Deny => "no", Choices.Ask when !Parts.Here.Contains(part) => "ask", null => "ask", _ => "yes" });
            if (grant is not null) body = body.With("levels", J.Obj(choices.Keys.Select(p => KeyValuePair.Create(p, grant.Json))));
        }
        return _hub.Api.Put($"/api/phone/access/silicons/{HandleOf(silicon).Enc()}", body);
    }
    private Task<J> Tell(Who silicon, string part, string? choice, Grant? grant = null) => Tell(silicon, new Dictionary<string, string?> { [part] = choice }, grant);

    /// <summary>Only from a press in Beetle's own window. Kept here first; undone when Beetle does not take it.</summary>
    public async Task Allow(Who silicon, string part, Grant? grant = null)
    {
        silicon = Known(silicon);
        if (!Parts.Here.Contains(part))
        {
            await _facts.Settle(part);
            await Tell(silicon, part, grant is null ? Choices.Always : Choices.Of(grant));
            await Reread();
            _ = Register();
            return;
        }
        var back = Now(silicon, part);
        grant ??= new Grant(Parts.First(part), []);
        _choosing.Add(Key(silicon, part));
        try
        {
            May.Allow(silicon, part, grant);
            await Tell(silicon, part, Choices.Of(grant), grant);
            await Reread();
        }
        catch { back(); throw; }
        finally { _choosing.Remove(Key(silicon, part)); }
        Runner.Chosen(silicon, part);
    }

    /// <summary>Puts back what is chosen for it now.</summary>
    private Action Now(Who silicon, string part)
    {
        var (was, denied) = (May.Chosen(silicon, part), May.Denied(silicon, part));
        return () => { if (was is not null) May.Allow(silicon, part, was); else if (denied) May.Deny(silicon, part); else May.Take(silicon, part); };
    }

    /// <summary>Refused from here on, and what goes on ends: at once, whether or not Beetle can be reached. It hears of it now, or when this PC next asks how it stands.</summary>
    public async Task Deny(Who silicon, string part)
    {
        silicon = Known(silicon);
        if (Parts.Here.Contains(part)) May.Deny(silicon, part);
        await Tell(silicon, part, Choices.Deny);
        await Reread();
    }

    /// <summary>As if nothing had been chosen. Ends here at once, whether or not Beetle can be reached.</summary>
    public async Task Take(Who silicon, string part)
    {
        silicon = Known(silicon);
        if (Parts.Here.Contains(part)) May.Take(silicon, part);
        await Tell(silicon, part, null);
        await Reread();
    }

    /// <summary>What was allowed to any silicon is so no more, and each asks again: here at once, whether or not Beetle can be reached. It hears of it now, or when this PC next asks how it stands.</summary>
    public async Task TakeAll()
    {
        var was = May.All();
        May.TakeAll();
        Runner.StopAll("Everything was turned off on this PC.");
        foreach (var (who, parts) in was) await Quietly(Tell(who, parts.Keys.ToDictionary(p => p, _ => (string?)null)));
        await Reread();
    }

    /// <summary>The answer to a thing that waits, pressed in Beetle's own window. It is for this one, and with a choice also for all that come after it.</summary>
    /// <param name="answer">once, no, or a choice: always, ask or deny</param>
    public async Task Answer(Item i, string answer)
    {
        var part = i.Job.Part;
        switch (answer)
        {
            case Choices.Deny: await Deny(i.Silicon, part); break;
            case Choices.Always or Choices.Ask:
                // This one goes ahead also when Beetle does not take the choice.
                Runner.Answer(i, true);
                await Allow(i.Silicon, part, new Grant(answer == Choices.Always ? Level.Always : Level.Ask, []));
                break;
            default: Runner.Answer(i, answer == "once"); break;
        }
    }

    /// <summary>The one switch for all of it.</summary>
    public async Task SetOff(bool off)
    {
        _switching = true;
        try
        {
            May.Off = off;
            if (off) Runner.StopAll();
            if (Target.Length == 0) return;
            if (off) await _hub.Api.Put($"/api/phone/access/devices/{Target.Enc()}", J.Obj(("on", false), ("from", Device))); else await TellOn();
            await Reread();
        }
        finally { _switching = false; }
    }
    // Until Beetle took it, what it says of this PC is older than what was pressed here.
    private async Task<J> TellOn() { var r = await _hub.Api.Put($"/api/phone/access/devices/{Target.Enc()}", J.Obj(("on", true), ("from", Device))); May.OwesOn = false; return r; }

    public async Task SetPhoneAsks(bool on) { May.PhoneAsks = on; await Register(true); }

    /// <summary>The answer to a silicon that asks for some parts before it uses them.</summary>
    /// <param name="answer">always, ask, deny or later</param>
    public async Task Answer(J request, string answer, IReadOnlyCollection<string>? only = null)
    {
        var who = Known(new Who(request["silicon"]));
        var caps = only?.ToList() ?? request.Strings("caps");
        var here = answer == "later" ? [] : caps.Where(Parts.Here.Contains).ToList();
        var grant = answer switch { Choices.Always => new Grant(Level.Always, []), Choices.Ask => new Grant(Level.Ask, []), _ => null };
        var back = here.Select(p => Now(who, p)).ToList();
        foreach (var p in here) _choosing.Add(Key(who, p));
        try
        {
            foreach (var p in here) if (grant is null) May.Deny(who, p); else May.Allow(who, p, grant);
            if (grant is not null) foreach (var p in caps.Except(here)) await _facts.Settle(p);
            var body = J.Obj(("caps", J.Texts(caps)), ("from", Device));
            body = State["silicons"].Items.Any(Knows) ? body.With("answer", answer == Choices.Ask ? "each" : answer)
                : body.With("answer", grant is not null ? "allow" : answer == Choices.Deny ? "never" : answer).With("levels", grant is not null && here.Count > 0 ? J.Obj(here.Select(p => KeyValuePair.Create(p, grant.Json))) : null);
            await _hub.Api.Post($"/api/phone/requests/{request.S("id").Enc()}", body);
            await Reread();
        }
        catch { if (grant is not null) back.ForEach(b => b()); throw; }
        finally { foreach (var p in here) _choosing.Remove(Key(who, p)); }
        if (grant is not null) foreach (var p in here) Runner.Chosen(who, p);
    }

    /// <summary>Things that wait for a yes, of the parts that Beetle keeps for this PC.</summary>
    public IReadOnlyList<J> Permits => _permits;

    /// <param name="answer">once, no, or a choice: always, ask or deny</param>
    public async Task Answer(J permit, Who silicon, string answer)
    {
        var id = permit.S("id");
        if (answer is Choices.Always or Choices.Ask) await _facts.Settle(permit.S("part"));
        try { await _hub.Api.Post($"/api/phone/permits/{id.Enc()}", J.Obj(("answer", answer == Choices.Ask ? "each" : answer), ("from", Device))); }
        // One that needs no answer any more goes, too.
        catch (ApiError e) when (!e.Soft) { Gone(id); throw; }
        Gone(id);
        await Reread();
        _ = Register();
    }
    private void Gone(string id) { Down(id); if (_permits.RemoveAll(p => p.S("id") == id) > 0) Changed?.Invoke(); }

    // ---------- what silicons put here ----------

    private async Task Inbox()
    {
        var after = _hub.Prefs["inbox_seq"].Number;
        var r = await _hub.Api.Get($"/api/phone/inbox?after={(long)(after ?? 0)}&device={Device.Enc()}");
        if (r.Lo("seq") is not { } seq) return;
        _hub.Prefs["inbox_seq"] = seq;
        // What was there before this PC joined is not news.
        if (after is null) return;
        await StillUp();
        foreach (var i in r["items"].Items)
        {
            // Answered on another device already, or meant for one.
            if (i["answered"].IsObject || i.Said("target") is { } t && t != Target) continue;
            if (i.S("kind") == "permit")
            {
                // What only this PC allows is never answered this way.
                if (i.Said("target") is null || Parts.Here.Contains(i.S("part"))) continue;
                _permits.RemoveAll(p => p.S("id") == i.S("id"));
                _permits.Add(i);
                Changed?.Invoke();
            }
            _hub.Prefs["inbox_up"] = J.Obj(_hub.Prefs["inbox_up"].Fields.Append(KeyValuePair.Create(i.S("id"), J.Obj(("seq", i["seq"]), ("kind", i.S("kind"))))).DistinctBy(x => x.Key).TakeLast(40));
            Arrived?.Invoke(i);
        }
        if (r["items"].Items.Count == 50) await Inbox();
    }

    /// <summary>One that was shown here needs nobody any more: answered on another device, or gone.</summary>
    public event Action<string>? Over;

    // What this PC shows of it, also since an earlier start: Windows keeps a notification longer than Beetle runs.
    private async Task StillUp()
    {
        var up = _hub.Prefs["inbox_up"].Fields;
        if (up.Count == 0) return;
        var there = State["requests"].Items.Select(q => q.S("id")).ToHashSet();
        var asked = up.Where(x => x.Value.S("kind") != "access").ToDictionary(x => x.Key, x => x.Value.Lo("seq") ?? 0);
        for (var from = asked.Values.DefaultIfEmpty(0).Min() - 1; asked.Count > 0;)
        {
            var r = await _hub.Api.Get($"/api/phone/inbox?after={from}&device={Device.Enc()}");
            foreach (var i in r["items"].Items.Where(i => !i["answered"].IsObject)) there.Add(i.S("id"));
            if (r["items"].Items.Count < 50 || r.Lo("seq") is not { } seq || seq <= from) break;
            from = seq;
        }
        foreach (var id in up.Keys.Where(id => !there.Contains(id))) { Gone(id); Over?.Invoke(id); }
    }
    private void Down(string id) { if (_hub.Prefs["inbox_up"].Fields.ContainsKey(id)) _hub.Prefs["inbox_up"] = J.Obj(_hub.Prefs["inbox_up"].Fields.Where(x => x.Key != id)); }

    public Task Tell(params J[] events) => Quietly(_hub.Api.Post("/api/phone/events", J.Obj(("device", Device), ("events", J.Arr(events)))));
    /// <summary>Their answer to a silicon's question, or that they put it away.</summary>
    public Task AnswerAsk(string id, string? choice, bool typed = false)
    {
        Down(id);
        return Tell(J.Obj(("id", $"an-{id}"), ("kind", "answer"), ("answer", id), ("choice", choice), ("typed", typed ? true : null), ("dismissed", choice is null ? true : null), ("at", When.Iso())));
    }

    public Task TapWidget(string key, string button) => Tell(J.Obj(("id", $"wt-{Guid.NewGuid():N}"), ("kind", "widget"), ("widget", key), ("button", button), ("at", When.Iso())));
    public Task TickWidget(string key, string row, bool on) => Tell(J.Obj(("id", $"wt-{Guid.NewGuid():N}"), ("kind", "widget"), ("widget", key), ("row", row), ("checked", on), ("at", When.Iso())));

    private async Task Clock(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try { await Task.Delay(TimeSpan.FromSeconds(15), ct); } catch (OperationCanceledException) { return; }
            var rules = State["rules"].Items.Where(r => r.Said("target") is not { } t || t == Target).ToList();
            if (rules.Count == 0 || May.Off) continue;
            foreach (var (rule, e) in _rules.Look(rules, _facts.Signals(Allowed(Parts.Apps)), DateTimeOffset.Now))
            {
                RuleFired?.Invoke(rule);
                await Tell(e);
            }
        }
    }

    private static async Task Quietly(Task t) { try { await t; } catch (ApiError) { } }
}
