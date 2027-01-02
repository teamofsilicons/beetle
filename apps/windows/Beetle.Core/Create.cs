using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Beetle.Core;

/// <summary>A new silicon's id, by the rules Silicon Accounts and Beetle's web have for it.</summary>
public static partial class SiliconId
{
    public const string Hint = "Its address on Silicon. Can’t be changed later.";
    public const string Invalid = "Use 3 to 30 lowercase letters, numbers, - or _, starting and ending with a letter or number.";
    public static bool Valid(string id) => Regex.IsMatch(id, "^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$");

    /// <summary>The id a name suggests.</summary>
    public static string Slug(string name)
    {
        var plain = string.Concat(name.ToLowerInvariant().Normalize(NormalizationForm.FormKD).Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark));
        var s = Regex.Replace(plain, "[^a-z0-9]+", "-").TrimStart('-');
        return (s.Length > 30 ? s[..30] : s).TrimEnd('-');
    }

    /// <summary>What is typed into the id's box, as it is kept: lowercase, without "si:", anything else a hyphen.</summary>
    public static string Clean(string typed)
    {
        var s = typed.ToLowerInvariant();
        if (s.StartsWith("si:", StringComparison.Ordinal)) s = s[3..];
        s = Regex.Replace(s, "[^a-z0-9_-]", "-");
        return s.Length > 30 ? s[..30] : s;
    }
}

public enum StepState { Wait, Run, Done, Bad }
public sealed record DeployStep(string Key, string Label, StepState State = StepState.Wait, string Detail = "");

/// <summary>Silicon Accounts asking the carbon, once, to let Beetle manage their silicons.</summary>
public sealed record Approval(string? Code = null, string? Link = null, string? Problem = null);

/// <summary>What the minds of a silicon are told, to show and to change: of one that exists, or of one about to be made.</summary>
public interface IMinds
{
    /// <summary>{ minds: [{ name, model, dna, defaultDna }], files: [{ path, text, default }], genes: [{ id, title, description, on }] }</summary>
    J? View { get; }
    /// <summary>Its file is written by hand: shown, not changed.</summary>
    bool Locked { get; }
    bool CanUndo { get; }
    Task<bool> SaveDna(string mind, IEnumerable<J> parts);
    Task<bool> SavePrompt(string path, string text);
    Task<bool> SaveGenes(IEnumerable<string> ids);
    Task Undo();
}

/// <summary>
/// The advanced level of making a silicon: what each mind thinks with and is told, its genes and its apps.
/// Starts as what every new silicon is (GET /api/blueprint); only what was changed is sent.
/// </summary>
public sealed class Setup(Api api) : IMinds
{
    private J _models = J.Obj(), _options = J.Obj(), _dna = J.Obj(), _files = J.Obj();
    private List<string>? _genes, _apps;
    private readonly Stack<(J Dna, J Files, List<string>? Genes)> _was = new();
    private J _blueprint = J.Null;

    public event Action? Changed;
    /// <summary>Null until it was asked for; false when this Beetle has none (then only the usual silicon can be made, and changed afterwards).</summary>
    public bool? Here { get; private set; }

    public async Task Load()
    {
        if (Here is not null) return;
        try { _blueprint = await api.Get("/api/blueprint"); Here = true; }
        catch (ApiError e) when (e.Status == 404) { Here = false; }
        Changed?.Invoke();
    }

    public IReadOnlyList<J> Minds => _blueprint["minds"].Items;
    public string ModelOf(string mind) => _models.Said(mind) ?? "";
    public J OptionsOf(string mind) => _options[mind].IsObject ? _options[mind] : J.Obj();
    public void SetModel(string mind, string model) { _models = _models.With(mind, model.OrNull()); Changed?.Invoke(); }
    public void SetOptions(string mind, J options) { _options = _options.With(mind, options); Changed?.Invoke(); }

    /// <summary>The apps it gets besides the ones every silicon has.</summary>
    public IReadOnlyList<string> Apps => _apps ?? [.. _blueprint["apps"].Strings("default")];
    public IReadOnlyList<string> CoreApps => [.. _blueprint["apps"].Strings("core")];
    public void SetApp(string id, bool on) { _apps = [.. Apps.Where(a => a != id)]; if (on) _apps.Add(id); Changed?.Invoke(); }

    /// <summary>What a silicon asked for, as Beetle fills the form in with it.</summary>
    public void Fill(J asked)
    {
        foreach (var (name, m) in asked["minds"].Fields)
        {
            _models = _models.With(name, m.Said("model"));
            if (m["modelOptions"].IsObject) _options = _options.With(name, m["modelOptions"]);
            if (m["dna"].IsArray) _dna = _dna.With(name, J.Arr(m["dna"].Items.Select(PartOf)));
        }
        _files = asked["files"].IsObject ? asked["files"] : _files;
        _genes = asked["genes"].IsArray ? asked.Strings("genes") : _genes;
        _apps = asked["apps"].IsArray ? asked.Strings("apps") : _apps;
        Changed?.Invoke();
    }

    // One part of what a mind is told, from how it is sent: words, a command or a file, or an entry of a silicon's own file.
    private static J PartOf(J sent)
    {
        if (sent.IsObject) return sent.So("words") is { } w ? J.Obj(("kind", "words"), ("text", w)) : sent.So("command") is { } c ? J.Obj(("kind", "command"), ("text", c)) : J.Obj(("kind", "file"), ("path", sent.S("file")));
        var e = sent.Text ?? "";
        return e.StartsWith('"') || e.StartsWith('\'') ? J.Obj(("entry", e), ("kind", "words"), ("text", e.Length > 1 ? e[1..^1] : "")) : e.StartsWith('!') ? J.Obj(("entry", e), ("kind", "command"), ("text", e[1..].Trim()))
            : e.StartsWith("g:", StringComparison.Ordinal) ? J.Obj(("entry", e), ("kind", "gene"), ("text", e[2..])) : J.Obj(("entry", e), ("kind", "file"), ("path", e));
    }

    public bool Locked => false;
    public bool CanUndo => _was.Count > 0;
    public J? View
    {
        get
        {
            if (Here != true) return null;
            var files = _blueprint["files"].Items.Select(f => f.With("default", f["text"]).With("text", _files[f.S("path")].IsText ? _files[f.S("path")] : f["text"]));
            return J.Obj(("minds", J.Arr(Minds.Select(m => m.With("defaultDna", m["dna"]).With("dna", _dna[m.S("name")].IsArray ? _dna[m.S("name")] : m["dna"])))),
                ("files", J.Arr(files)), ("genes", J.Arr(_blueprint["genes"].Items.Select(g => g.With("on", _genes?.Contains(g.S("id")) ?? g.B("default"))))));
        }
    }

    private Task<bool> Do(Action how) { _was.Push((_dna, _files, _genes)); how(); Changed?.Invoke(); return Task.FromResult(true); }
    public Task<bool> SaveDna(string mind, IEnumerable<J> parts) { var all = J.Arr(parts); return Do(() => _dna = _dna.With(mind, all)); }
    public Task<bool> SavePrompt(string path, string text) => Do(() => _files = _files.With(path, text == _blueprint["files"].Items.FirstOrDefault(f => f.S("path") == path)?.S("text") ? null : text));
    public Task<bool> SaveGenes(IEnumerable<string> ids) { var all = ids.ToList(); return Do(() => _genes = all); }
    public Task Undo() { if (_was.TryPop(out var was)) { (_dna, _files, _genes) = was; Changed?.Invoke(); } return Task.CompletedTask; }

    /// <summary>What is sent with the new silicon. Null when nothing was changed.</summary>
    public J? Sent
    {
        get
        {
            if (Here != true) return null;
            var minds = J.Obj();
            foreach (var name in Minds.Select(m => m.S("name")))
            {
                var m = J.Obj(("model", ModelOf(name).OrNull()), ("modelOptions", OptionsOf(name).Fields.Count > 0 ? OptionsOf(name) : null), ("dna", _dna[name].IsArray ? J.Arr(_dna[name].Items.Select(SiliconSettings.Wire)) : null));
                if (m.Fields.Count > 0) minds = minds.With(name, m);
            }
            var all = J.Obj(("minds", minds.Fields.Count > 0 ? minds : null), ("files", _files.Fields.Count > 0 ? _files : null), ("genes", _genes is null ? null : J.Texts(_genes)), ("apps", _apps is null ? null : J.Texts(_apps)));
            return all.Fields.Count > 0 ? all : null;
        }
    }

    /// <summary>Whether it could be made like this. Null when it could; else what is wrong, in Beetle's words.</summary>
    public async Task<string?> Check()
    {
        if (Sent is not { } sent) return null;
        try { await api.Post("/api/blueprint/check", J.Obj(("advanced", sent))); return null; }
        catch (ApiError e) when (e.Offline || e.Status == 404) { return null; }                 // checked again when it is made
        catch (ApiError e) { return e.Saying; }
    }
}

/// <summary>
/// A silicon being made, or (with <c>resume</c>) one made earlier and never deployed, being finished:
/// who it is, then it is deployed with each step shown.
/// </summary>
public sealed class Creating(Hub hub, string? resume = null)
{
    private Api Api => hub.Api;
    private bool _touched;
    private Making? _making;
    private int _seq;
    private TaskCompletionSource<bool>? _approving;
    private CancellationTokenSource? _approval;

    public string? Resume { get; } = resume;
    public string Name { get; private set; } = "";
    public string Handle { get; private set; } = "";
    public string About { get; set; } = "";
    public string Seed { get; private set; } = Creature.NewSeed();
    public (byte[] Data, string Mime)? Photo { get; private set; }
    public string Hint { get; private set; } = SiliconId.Hint;
    /// <summary>Null: neither. True: the id is free. False: it can't be used.</summary>
    public bool? HintGood { get; private set; }
    public bool IdOk { get; private set; }
    public string TimeZone { get; set; } = IanaZone();
    /// <summary>The advanced level.</summary>
    public Setup Setup { get; } = new(hub.Api);

    public SiliconSpec? Spec { get; private set; }
    public List<DeployStep> Steps { get; private set; } = [];
    public bool Deploying { get; private set; }
    public bool Failed { get; private set; }
    public string? Problem { get; private set; }
    public List<string> Issues { get; private set; } = [];
    public bool NeedsHome { get; private set; }
    public bool IdTaken { get; private set; }
    public Approval? Asks { get; private set; }
    public SiliconSpec? Made { get; private set; }
    /// <summary>The organization it will belong to, and who can use it there. Null: it is their own.</summary>
    public MyOrg? Org { get; } = hub.Repo.Me?.Org;
    public Org.Use Use { get; set; } = Core.Org.Use.Rest;
    /// <summary>It couldn't be made in the name it is made in, so the organization's owners and admins were asked for it.</summary>
    public bool Wished { get; private set; }
    /// <summary>What its id ends with there: ".acme".</summary>
    public string After => Org is { } o ? "." + o.Id : "";
    private string Whole(string handle) => $"si:{handle}{After}";
    /// <summary>Said once it is live: the apps that couldn't be installed.</summary>
    public string? Missed { get; private set; }

    public bool Ready => Name.Trim().Length > 0 && IdOk;
    public event Action? Changed;
    private void Tell() => Changed?.Invoke();

    public static string IanaZone() => TimeZoneInfo.TryConvertWindowsIdToIanaId(TimeZoneInfo.Local.Id, out var iana) ? iana : TimeZoneInfo.Local.Id;

    public async Task Load()
    {
        if (Resume is null) return;
        try { Spec = new SiliconSpec(await Api.Get($"/api/silicons/{Resume.Enc()}")); Problem = null; } catch (ApiError e) { Problem = e.Saying; }
        Tell();
    }

    public void Named(string v)
    {
        Name = v.Length > 60 ? v[..60] : v;
        if (!_touched && SiliconId.Slug(Name) is var s && s != Handle) { Handle = s; Check(); }
        Tell();
    }

    public void Handled(string v)
    {
        var s = SiliconId.Clean(v);
        if (s == Handle) return;
        _touched = true;
        Handle = s;
        Check();
    }

    private void Hinted(string text, bool? good = null) { Hint = text; HintGood = good; Tell(); }

    private async void Check()
    {
        var mine = ++_seq;
        IdOk = false;
        var v = Handle;
        if (v.Length == 0) { Hinted(SiliconId.Hint); return; }
        if (!SiliconId.Valid(v)) { Hinted(SiliconId.Invalid, false); return; }
        Hinted("Checking…");
        await Task.Delay(350);
        if (mine != _seq) return;
        try
        {
            // (Beetle knows by the account that it is about one of the organization's.)
            var r = await Api.Get($"/api/ids/available?id={$"si:{v}".Enc()}");
            if (mine != _seq) return;
            IdOk = r["available"].Flag != false;
            Hinted(IdOk ? $"{Whole(v)} is free." : r.Said("message") ?? $"{Whole(v)} is taken. Try another.", IdOk);
        }
        catch (ApiError)
        {
            if (mine != _seq) return;
            IdOk = true;                       // checked again when the account is made
            Hinted("Couldn’t check it right now. It’s checked again when you make it.");
        }
    }

    /// <summary>What a silicon asked for is on this form, to be changed before it is made.</summary>
    public AskedFor? Asked { get; private set; }
    public void Fill(AskedFor a)
    {
        Asked = a;
        _touched = true;
        (Name, Handle, About, Seed) = (a.Form.S("name"), a.Form.S("handle"), a.Form.S("about"), a.Form.Said("seed") ?? Seed);
        if (a.Mime is { } mime) Photo = (a.Photo!, mime);
        if (a.Form["advanced"].IsObject) Setup.Fill(a.Form["advanced"]);
        Check();
    }

    /// <summary>Another creature; a chosen photo makes way for the creature it had.</summary>
    public void Shuffle() { if (Photo is not null) Photo = null; else Seed = Creature.NewSeed(); Tell(); }
    public void Pick(byte[] data, string mime) { Photo = (data, mime); Tell(); }

    /// <summary>Back to who it is, for another id when this one was taken.</summary>
    public void Edit()
    {
        if (Deploying || Spec is not null) return;
        if (IdTaken) { IdOk = false; Hint = Problem ?? $"{Whole(Handle)} is taken. Try another."; HintGood = false; }
        Steps = []; Failed = false; Problem = null; IdTaken = NeedsHome = false;
        Tell();
    }

    // ---------- deploying ----------

    private static readonly (string, string)[] All =
        [("account", "Creating its account"), ("files", "Writing its files"), ("check", "Checking everything"), ("apps", "Installing its apps"), ("start", "Starting it")];

    private static readonly Dictionary<string, string> AppNames = new()
    {
        ["dm"] = "Silicon DM", ["ring"] = "Ring", ["beetle-interface"] = "Beetle", ["briefcase"] = "Briefcase", ["write"] = "Write", ["present"] = "Present", ["browser"] = "Browser", ["waveform"] = "Waveform",
        ["hook"] = "Hook", ["remind"] = "Remind", ["commit"] = "Commit", ["calc"] = "Calc", ["ting"] = "Ting", ["silicon-stream"] = "Stream", ["silicon-accounts"] = "Accounts", ["silicon-apps"] = "Apps",
    };
    public static string AppName(string id) => AppNames.GetValueOrDefault(id) ?? id;

    public async Task Deploy()
    {
        if (Deploying) return;
        Deploying = true; Failed = false; Problem = null; Issues = []; NeedsHome = IdTaken = false;
        Steps = All.Where(s => s.Item1 != "account" || Spec is null).Select(s => new DeployStep(s.Item1, s.Item2)).ToList();
        Tell();
        var made = await Run();
        Deploying = false;
        if (Wished) Steps = []; else if (made is not null) Made = made; else Failed = true;
        Tell();
    }

    private void Mark(string key, StepState state, string? detail = null)
    {
        var at = Steps.FindIndex(s => s.Key == key);
        if (at < 0) return;
        Steps = Steps.Select((s, i) => i < at && s.State != StepState.Bad ? s with { State = StepState.Done, Detail = "" } : i == at ? s with { State = state, Detail = detail ?? s.Detail } : s).ToList();
        Tell();
    }

    /// <summary>Waits for its two long requests, whatever the line does.</summary>
    private Making Making => _making ??= new Making((method, path, body, seconds) => Approved(() => Api.Request(method, path, body, default, seconds)), Noted);

    /// <summary>A word beside the step that runs; "" takes it away again.</summary>
    private void Noted(string text)
    {
        if (Steps.FirstOrDefault(x => x.State == StepState.Run) is not { } step || text.Length == 0 && step.Detail != Making.Trying) return;
        Steps = Steps.Select(x => x == step ? x with { Detail = text } : x).ToList();
        Tell();
    }

    private SiliconSpec? Fail(string key, string text, List<string>? lines = null) { Mark(key, StepState.Bad); Problem = text; Issues = lines ?? []; Tell(); return null; }

    private async Task<SiliconSpec?> Run()
    {
        var s = Spec;
        if (s is null)
        {
            Mark("account", StepState.Run);
            try
            {
                var got = await Making.Account(Handle + After, J.Obj(("request", Asked?.Id), ("rev", Asked?.Rev), ("handle", Handle), ("displayName", Name.Trim()), ("description", About.Trim()), ("timezone", TimeZone), ("pfpSeed", Seed), ("use", Org is null ? null : Use.Json), ("advanced", Setup.Sent ?? (Asked is not null && Setup.Here == true ? J.Null : null))));
                if (got["request"].IsObject && got.S("handle").Length == 0) { Wished = true; _ = hub.Asks.Load(); return null; }
                s = new SiliconSpec(got);
            }
            catch (ApiError e)
            {
                NeedsHome = e.Code == "home_not_ready";
                IdTaken = e.Code == "exists";
                return Fail("account", e.Saying);
            }
            Spec = s;
            if (s.Raw.Said("seed") is { } kept) Seed = kept;
            _ = hub.Repo.LoadRail();
            if (Photo is { } p)
            {
                try { s = Spec = new SiliconSpec(await Approved(() => Api.Upload($"/api/silicons/{s.Handle.Enc()}/photo", p.Mime, "photo", new MemoryStream(p.Data), default, null, "PUT"))); }
                catch (ApiError e) { hub.Say($"{e.Message} You can add its photo later in its settings."); }
            }
        }
        var at = $"/api/silicons/{s.Handle.Enc()}";
        Mark("files", StepState.Run);
        using var follow = new CancellationTokenSource();
        _ = Follow(at, follow.Token);
        J r;
        try { r = await Making.Deploy(s.Handle, s.Stage == "deployed" ? s.Raw.So("deployedAt") : null); }
        catch (ApiError e) { follow.Cancel(); return Fail(Steps.FirstOrDefault(x => x.State == StepState.Run)?.Key ?? "files", e.Saying); }
        follow.Cancel();
        if (!r.B("ok")) return Fail("check", "Its files didn’t pass the check, so it wasn’t started.", r["check"]["issues"].Items.Select(x => x.S("message")).Where(x => x.Length > 0).Take(4).ToList());
        Finished();
        var missing = r["apps"].Items.Where(x => x.IsObject && !x.B("ok")).Select(x => AppName(x.S("app"))).ToList();
        if (missing.Count > 0) Missed = $"It’s running, but {Words.Listed(missing)} couldn’t be installed.";
        return r.Opt("silicon", x => new SiliconSpec(x)) ?? s;
    }

    private async Task Follow(string at, CancellationToken ct)
    {
        try
        {
            await foreach (var ev in Api.Stream($"{at}/events", ct))
            {
                if (ct.IsCancellationRequested) return;
                if (ev.Type != "deploy" || ev.So("step") is not { } step) continue;
                if (step == "done") continue;
                var d = ev.S("detail");
                Mark(step, StepState.Run, step == "apps" && d.StartsWith("Installing ", StringComparison.Ordinal) ? AppName(d[11..].Trim().TrimEnd('…')) : null);
            }
        }
        catch (OperationCanceledException) { }
    }

    private void Finished() { Steps = Steps.Select(s => s with { State = StepState.Done, Detail = "" }).ToList(); Tell(); }

    // ---------- the one approval Silicon Accounts may ask for ----------

    public async Task<J> Approved(Func<Task<J>> ask)
    {
        try { return await ask(); }
        catch (ApiError e) when (e.Code == "needs_account_approval")
        {
            _approving = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            BeginApproval();
            var ok = await _approving.Task;
            _approval?.Cancel();
            Asks = null;
            Tell();
            if (!ok) throw;
            return await ask();
        }
    }

    public async void BeginApproval()
    {
        _approval?.Cancel();
        var stop = _approval = new CancellationTokenSource();
        Asks = new Approval();
        Tell();
        try
        {
            var d = await Api.Post("/api/auth/manage/start");
            Asks = new Approval(d.So("user_code"), d.Said("verification_uri_complete") ?? d.So("verification_uri"));
            Tell();
            var until = DateTimeOffset.UtcNow.AddSeconds(d.Io("expires_in") ?? 600);
            while (DateTimeOffset.UtcNow < until)
            {
                await Task.Delay(TimeSpan.FromSeconds(Math.Max(2, d.Io("interval") ?? 5)), stop.Token);
                try { if ((await Api.Post("/api/auth/manage/poll", J.Obj(("handle", d.So("handle"))))).S("status") == "done") { _approving?.TrySetResult(true); return; } }
                catch (ApiError e) when (e.Offline) { }
            }
            Asks = new Approval(Problem: "That approval expired.");
        }
        catch (OperationCanceledException) { return; }
        catch (ApiError e) { Asks = new Approval(Problem: e.Saying); }
        Tell();
    }

    public void CloseApproval() => _approving?.TrySetResult(false);
}
