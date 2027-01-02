namespace Beetle.Core;

public sealed record Field(string Name, string Label, string Placeholder, bool Secret, bool Required)
{
    public Field(J j) : this(j.S("name"), j.So("label") ?? j.S("name"), j.S("placeholder"), j.B("secret"), j.B("required")) { }
}

/// <summary>What a provider asks next of someone signing in there: a code to enter, one to bring back, or a form.</summary>
public sealed record SignInStep(string Account, string Kind, string Id, string Url, string UserCode, bool CodeOnly, string Title, int Every, List<Field> Fields)
{
    public SignInStep(J j) : this(j.S("account"), j.S("kind"), j.S("id"), j.S("url"), j.S("userCode"), j.B("codeOnly"), j.S("title"), Math.Max(1500, j.Io("every") ?? 2000), j.List("fields", x => new Field(x))) { }
}

/// <summary>Signing an AI account in to the Home. It happens on the provider's own page, in the browser.</summary>
public sealed class Connecting(Api api, Provider provider, string? account = null, ConnectWay? way = null)
{
    private readonly CancellationTokenSource _stop = new();
    private int _misses;

    public Provider Provider { get; } = provider;
    /// <summary>The way that was chosen, for a provider that has several.</summary>
    public ConnectWay? Way { get; } = way;
    public SignInStep? Step { get; private set; }
    public string? Problem { get; private set; }
    public string? Note { get; private set; }
    public bool Working { get; private set; }
    public bool Interrupted => _misses > 0;
    /// <summary>Answers where the provider sends the browser at the end, on this PC, while that can be had. Without it the address is pasted.</summary>
    private SignInListener? _listener;
    public bool Listening => _listener is not null;
    /// <summary>The address the browser came back with, to be given again if the Home didn't get it.</summary>
    public string? Landed { get; private set; }
    public string? Connected { get; private set; }
    public bool Over => Connected is not null || Problem is not null;
    public event Action? Changed;

    public async Task Start()
    {
        try
        {
            var r = await api.Request("POST", "/api/home/connect", J.Obj(("plugin", Provider.Plugin), ("account", account), ("method", Way?.Method), ("slot", Way?.Slot), ("listens", true)), _stop.Token, 90);
            Step = new SignInStep(r["step"]);
            if (_stop.IsCancellationRequested) { await Cancel(); return; }
            if (!Took(r["step"]) && Step.Kind == "device_code") _ = Watch();
            if (Step.Kind == "oauth") _ = Listen(r["step"]["listen"]);
        }
        catch (ApiError e) { Problem = e.Saying; }
        catch (OperationCanceledException) { return; }
        Changed?.Invoke();
    }

    private Task<J> Post(string action, params (string, J?)[] more) =>
        api.Request("POST", "/api/home/auth", J.Obj([("action", action), ("account", Step!.Account), ("step", Step.Id), .. more]), default, 90);

    private bool Took(J r)
    {
        if (r.S("kind") != "done") return false;
        if (r.S("status") == "authenticated") Connected = r.So("account") ?? Step?.Account ?? "";
        else Problem = r.Said("message") ?? "That sign-in didn’t go through. Nothing was changed.";
        _stop.Cancel();
        _listener?.Dispose();
        _listener = null;
        Changed?.Invoke();
        return true;
    }

    private async Task Listen(J listen)
    {
        if (SignInListener.Open(listen) is not { } l) return;
        _listener = l;
        var address = await l.Arrived;
        if (_listener != l) return;
        _listener = null;
        Landed = address;
        if (address is not null) await Submit(address); else Changed?.Invoke();
    }

    /// <summary>The address is pasted after all.</summary>
    public void Paste() { var l = _listener; _listener = null; l?.Dispose(); Changed?.Invoke(); }

    private async Task Watch()
    {
        while (!Over)
        {
            try { await Task.Delay(Step!.Every, _stop.Token); } catch (OperationCanceledException) { return; }
            try
            {
                var r = await Post("poll");
                if (Over || Took(r)) return;
                if (_misses > 0) { _misses = 0; Changed?.Invoke(); }
            }
            catch (ApiError e)
            {
                if (Over) return;
                if (++_misses >= 3 || e.Status == 400) { Problem = e.Saying; _stop.Cancel(); }
                Changed?.Invoke();
            }
        }
    }

    /// <summary>What a field of its form is called: a key alone by whose it is, as it was chosen.</summary>
    public string LabelOf(Field f) => Way is { Method: "api_key" } w && Step?.Fields.Count == 1 ? w.Words : f.Label;

    public Task Submit(string code) => Send(("code", code.Trim()), $"{Provider.Name} didn’t take that code. It may be cut off or too old. Please copy all of it once more.");
    public Task Submit(IReadOnlyDictionary<string, string> fields) => Send(("fields", J.Obj(fields.Select(f => KeyValuePair.Create(f.Key, (J)f.Value.Trim()!)))), $"{Provider.Name} didn’t take that. Please check it and try again.");

    private async Task Send((string, J?) what, string otherwise)
    {
        if (Working || Over) return;
        (Working, Note) = (true, null);
        Changed?.Invoke();
        try { if (!Took(await Post("submit", what))) Note = otherwise; }
        catch (ApiError e) { if (e.Code == "sign_in_over") Problem = e.Saying; else Note = e.Saying; }
        Working = false;
        Changed?.Invoke();
    }

    public async Task Cancel()
    {
        _stop.Cancel();
        _listener?.Dispose();
        _listener = null;
        if (Step is not null && !Over) try { await Post("cancel"); } catch (ApiError) { }
    }
}

/// <summary>The Home: the carbon's AI accounts, and what is left on each.</summary>
public sealed class HomeModel(Hub hub)
{
    public HomeView? View { get; private set; } = hub.Prefs["home"] is { IsObject: true } kept ? new HomeView(kept) : null;
    public string? Problem { get; private set; }
    public bool Loading { get; private set; }
    public J Routing { get; private set; } = J.Null;
    public event Action? Changed;

    public async Task Load(bool refresh = false)
    {
        if (Loading) return;
        Loading = true;
        Changed?.Invoke();
        try
        {
            var r = await hub.Api.Request("GET", refresh ? "/api/home?refresh=1" : "/api/home", null, default, 90);
            hub.Prefs["home"] = r;
            (View, Problem) = (new HomeView(r), null);
        }
        catch (ApiError e) { Problem = e.Saying; }
        Loading = false;
        Changed?.Invoke();
    }

    public async Task Rename(HomeAccount a, string name) { await hub.Api.Patch($"/api/home/accounts/{a.Id.Enc()}", J.Obj(("name", name.Trim()))); await Load(); }
    public async Task Remove(HomeAccount a) { await hub.Api.Delete($"/api/home/accounts/{a.Id.Enc()}"); await Load(); }
    /// <summary>Asks the account to say something, so it is known to work.</summary>
    public async Task<(bool Ok, string Words)> Try(HomeAccount a)
    {
        var r = await hub.Api.Request("POST", $"/api/home/accounts/{a.Id.Enc()}/ping", null, default, 120);
        return (r.B("ok"), r.Said("text") ?? r.Said("message") ?? (r.B("ok") ? "It works." : "It didn’t answer."));
    }

    /// <summary>Which model does which kind of work, for every silicon that follows the Home. Whoever asks shows it: the rest of the Home is as it was.</summary>
    public async Task LoadRouting() { try { Routing = await hub.Api.Get("/api/home/routing"); } catch (ApiError) { Routing = J.Null; } }
    /// <summary>The models of one kind of work, in the order they are tried.</summary>
    public async Task SaveRouting(J category, IReadOnlyList<string> models)
    {
        await hub.Api.Put($"/api/home/routing/{category.S("id").Enc()}", J.Obj(("revision", category["revision"]), ("models", J.Texts(models)), ("options", category["options"].IsObject ? category["options"] : J.Obj()), ("automatic", false)));
        await LoadRouting();
    }
    public async Task ResetRouting(J category)
    {
        await hub.Api.Put($"/api/home/routing/{category.S("id").Enc()}", J.Obj(("revision", category["revision"]), ("models", category["models"]), ("options", J.Obj()), ("reset", true)));
        await LoadRouting();
    }

    /// <summary>Which lists would change, and how: back to the usual ones ("defaults"), or on to the newest ("latest"). Changes nothing.</summary>
    public Task<J> PreviewReset(string to) => hub.Api.Post("/api/home/routing/reset/preview", J.Obj(("to", to)));
    /// <summary>Does it for the lists picked in that preview, and only while nothing changed since.</summary>
    public async Task Reset(J preview, IEnumerable<string> only)
    {
        await hub.Api.Post("/api/home/routing/reset", J.Obj(("to", preview["to"]), ("only", J.Texts(only)), ("stamp", preview["stamp"])));
        await LoadRouting();
    }

    /// <summary>Null when this Beetle can't say (then a change is for one silicon).</summary>
    public async Task<Reach?> Reaches(string kind, string handle)
    {
        try
        {
            var (all, lists) = (hub.Api.Get("/api/home/followers"), hub.Api.Get("/api/home/routing"));
            var uses = (await all)["silicons"].Items.Where(s => s.S("handle") == handle || s["minds"].Items.Any(m => m.S("kind") == kind)).ToList();
            var list = (await lists)["categories"].Items.FirstOrDefault(c => c.S("id") == kind);
            Who Of(J s) => new(s.With("name", s["displayName"]).With("kind", "silicon"));
            bool Follows(J s) => s.S("handle") == handle || s["minds"].Items.Any(m => m.S("kind") == kind && m.B("follows"));
            return list is null ? null : new(list, [.. uses.Where(Follows).Select(Of)], [.. uses.Where(s => !Follows(s)).Select(Of)]);
        }
        catch (ApiError e) when (e.Status == 404) { return null; }
    }

    /// <summary>For every silicon that follows the Home: this model first, the others behind it for when it runs out. Answers how to put it back.</summary>
    public async Task<Func<Task>> ForAll(Reach reach, string? model, J options)
    {
        var (id, was, had) = (reach.List.S("id"), reach.List.Strings("models").ToList(), reach.List["options"].IsObject ? reach.List["options"] : J.Obj());
        async Task<J> Put(J revision, IEnumerable<string> models, J o) => (await hub.Api.Put("/api/home/routing", J.Obj(("lists", J.Obj((id, J.Obj(("revision", revision), ("models", J.Texts(models)), ("options", o))))))))["categories"][0];
        var saved = await Put(reach.List["revision"], model is null ? was : [model, .. was.Where(m => m != model)], had.Merge(options));
        return () => Put(saved["revision"], was, had);
    }
}

/// <summary>Whom a change of model reaches: the silicons that let the Home pick for this kind of work, and those with a choice of their own.</summary>
public sealed record Reach(J List, IReadOnlyList<Who> Follow, IReadOnlyList<Who> Own);

/// <summary>A silicon's settings. A change is saved as it is made; one that needs a restart says so, and waits for the press.</summary>
public sealed class SiliconSettings(Hub hub, string handle) : IMinds
{
    private string At => $"/api/silicons/{Handle.Enc()}";
    public string Handle { get; } = handle;
    public SiliconSpec? Spec { get; private set; }
    public string? Problem { get; private set; }
    public bool Busy { get; private set; }
    public List<string> Issues { get; private set; } = [];
    public event Action? Changed;
    public event Action<string>? Said;

    public static readonly IReadOnlyDictionary<string, (string Name, string About)> Minds = new Dictionary<string, (string, string)>
    {
        ["intuit"] = ("Talks with you", "Reads every message and answers. Quick by default."), ["advisor"] = ("Thinks things through", "Called in for hard questions and plans. Careful by default."),
        ["worker"] = ("Does the work", "Runs tasks from start to end: files, code, the web."), ["main"] = ("Its one mind", "Talks with you and does the work."),
    };
    public static (string Name, string About) Mind(string id) => Minds.TryGetValue(id, out var m) ? m : (id, "One of this silicon’s minds.");

    private void Take(J r) { Spec = new SiliconSpec((Spec?.Raw ?? J.Obj()).Merge(r)); Problem = null; Changed?.Invoke(); }

    /// <summary>It is there, for others in their organization.</summary>
    public bool NotTheirs { get; private set; }
    public async Task Load() { try { Take(await hub.Api.Get(At)); NotTheirs = false; } catch (ApiError e) { (Problem, NotTheirs) = (e.Saying, e.Code == "no_right"); Changed?.Invoke(); } }

    private async Task<bool> Do(Func<Task<J>> how)
    {
        if (Busy) return false;
        Busy = true;
        Changed?.Invoke();
        try { Take(await how()); return true; }
        catch (ApiError e) { Said?.Invoke(e.Saying); return false; }
        finally { Busy = false; Changed?.Invoke(); }
    }

    public Task<bool> Save(J patch) => Do(() => hub.Api.Patch(At, patch));
    public Task<bool> Rename(string name) => Save(J.Obj(("displayName", name.Trim())));
    public Task<bool> Describe(string about) => Save(J.Obj(("description", about.Trim())));
    public Task<bool> SetApps(IEnumerable<string> apps) => Save(J.Obj(("apps", J.Texts(apps))));
    public Task<bool> SetModel(string mind, string model) => Save(J.Obj(("models", J.Obj((mind, model)))));
    public Task<bool> SetOptions(string mind, J options) => Save(J.Obj(("modelOptions", J.Obj((mind, options)))));
    public Task<bool> Photo(byte[] data, string mime, string name) => Do(() => hub.Api.Upload($"{At}/photo", mime, name, new MemoryStream(data), method: "PUT"));
    public Task<bool> NoPhoto() => Do(() => hub.Api.Delete($"{At}/photo"));
    public Task<bool> Creature(string seed) => Do(() => hub.Api.Put($"{At}/avatar", J.Obj(("pfpSeed", seed))));
    /// <param name="what">start, stop, pause, resume or restart</param>
    public Task<bool> Act(string what) => Do(() => hub.Api.Request("POST", $"{At}/action", J.Obj(("action", what)), default, 120));

    /// <summary>Restarts it with what was changed.</summary>
    public async Task Apply()
    {
        Issues = [];
        await Do(async () =>
        {
            var r = await hub.Api.Request("POST", $"{At}/deploy", J.Obj(), default, 900);
            if (!r.B("ok")) Issues = r["check"]["issues"].Items.Take(8).Select(i => $"Line {i.S("line")}: {i.S("message")}").ToList();
            Said?.Invoke(r.B("ok") ? $"{Spec?.Name} restarted with your changes." : "It wasn’t restarted: its files didn’t pass the check, so it keeps running as it was.");
            return r["silicon"].IsObject ? r["silicon"] : J.Obj();
        });
    }

    public async Task Delete(bool account) => await hub.Api.Delete(At, J.Obj(("confirm", Spec!.Id), ("deleteAccount", account)));

    // ---------- the advanced level ----------

    public Task<J> Models() => hub.Api.Get("/api/home/models");
    public Task<J> ModelsNow() => hub.Api.Get($"{At}/models/now");
    public Task<J> Catalog(string q = "") => hub.Api.Get("/api/catalog/apps" + (q.IsBlank() ? "" : $"?q={q.Enc()}"));
    public async Task<List<string>> Files() => (await hub.Api.Get($"{At}/files"))["items"].Items.Select(f => f.IsText ? f.Text! : f.S("path")).ToList();
    public async Task<string> FileText(string? path) => (await hub.Api.Get(path is null ? $"{At}/file" : $"{At}/files/{string.Join('/', path.Split('/').Select(p => p.Enc()))}")).S("text");
    public Task<J> Logs(string query = "") => hub.Api.Get($"{At}/logs{query}");

    /// <summary>What each of its minds is told (server/minds.js). Null when this Beetle has no such editor yet.</summary>
    public J? Prompts { get; private set; }
    public async Task LoadPrompts() { try { Prompts = await hub.Api.Get($"{At}/minds"); } catch (ApiError e) when (e.Status == 404) { Prompts = null; } Changed?.Invoke(); }
    public Task<bool> SavePrompt(string path, string text) => EditPrompts(J.Obj(("files", J.Obj((path, text)))));
    /// <summary>One part of what a mind reads, as the server takes it back.</summary>
    public static J Wire(J p) => !p["entry"].IsNull ? p["entry"] : p.S("kind") switch { "words" => J.Obj(("words", p.S("text"))), "command" => J.Obj(("command", p.S("text"))), _ => J.Obj(("file", p.S("path"))) };
    /// <summary>What a mind reads, in this order.</summary>
    public Task<bool> SaveDna(string mind, IEnumerable<J> parts) => EditPrompts(J.Obj(("dna", J.Obj((mind, J.Arr(parts.Select(Wire)))))));
    public Task<bool> SaveGenes(IEnumerable<string> ids) => EditPrompts(J.Obj(("genes", J.Texts(ids))));
    private async Task<bool> EditPrompts(J edit)
    {
        if (Prompts is null) return false;
        try { Prompts = await hub.Api.Patch($"{At}/minds", edit.With("revision", Prompts["revision"])); }
        catch (ApiError e) { Said?.Invoke(e.Saying); if (e.Code == "changed") await LoadPrompts(); return false; }
        if (Prompts["pending"].IsBool) Take(J.Obj(("pending", Prompts["pending"])));
        Changed?.Invoke();
        return true;
    }
    public J? View => Prompts;
    public bool Locked => Prompts?.S("mode") == "manual";
    public bool CanUndo => !Locked && Prompts?["canUndo"].IsObject == true;
    public async Task Undo() { try { Prompts = await hub.Api.Post($"{At}/minds/undo"); Changed?.Invoke(); } catch (ApiError e) { Said?.Invoke(e.Saying); } }

    // ---------- who else may talk to it ----------

    public J Share { get; private set; } = J.Null;
    public async Task LoadShare() { try { Share = await hub.Api.Get($"{At}/share"); } catch (ApiError e) { Said?.Invoke(e.Saying); } Changed?.Invoke(); }
    /// <summary>By a person's id (they are in at once) or by email (they get a letter).</summary>
    public Task<bool> ShareWith(string to) => ShareDo(J.Obj(("action", "invite"), (to.Contains('@') ? "email" : "carbon", to.Trim())));
    /// <summary>The link anyone can use to get in. <paramref name="renew"/> makes a new one, and the old one stops working.</summary>
    public Task<bool> ShareLink(bool renew = false) => ShareDo(J.Obj(("action", "link"), ("renew", renew ? true : null)));
    private async Task<bool> ShareDo(J body)
    {
        try { Share = await hub.Api.Post($"{At}/share", body); Changed?.Invoke(); return true; } catch (ApiError e) { Said?.Invoke(e.Saying); return false; }
    }
    public async Task Unshare(string id, bool invite) { try { await hub.Api.Delete($"{At}/share/{(invite ? "invites" : "guests")}/{id.Enc()}"); await LoadShare(); } catch (ApiError e) { Said?.Invoke(e.Saying); } }
}
