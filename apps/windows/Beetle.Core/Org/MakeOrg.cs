namespace Beetle.Core.Org;

/// <summary>
/// Making an organization: what it is called, a look at it before it is made, and that it is ready. The one tap at Silicon
/// Accounts that opens it comes after. An individual account makes it, whichever is in use: nobody needs a Beetle of their own
/// for it. What was typed, and the key it is made with, are kept until it is open: so a Beetle that was closed in between goes
/// on where it was, and never makes a second one.
/// </summary>
public sealed class MakeOrg
{
    /// <summary>Own: no individual account is signed in here to make it with.</summary>
    public enum At { Own, Details, Look, Making, Ready }
    private const string Kept = "org_making";
    private readonly Accounts _all;
    private Hub? _by;

    public At Now { get; private set; }
    public string Key { get; private set; } = NewKey();
    public string Name { get; private set; } = "";
    public string? LogoId { get; private set; }
    public string? Logo { get; private set; }
    /// <summary>The account it gave them, once it is made: "c:alex.acme".</summary>
    public string? Account { get; private set; }
    public IdAsk Id { get; }
    public IdAsk Handle { get; } = new();
    /// <summary>Why it couldn't be made. <see cref="ApiError.Code"/> says whether signing in once more is what it needs.</summary>
    public ApiError? Problem { get; private set; }
    public event Action? Changed;

    public Hub? By => _by;
    public Space Space => new(Name, Id.Value.OrNull() ?? Name, Logo);
    public string You => $"{Handle.Value}.{Id.Value}";
    public bool Ok => !Name.IsBlank() && Name.Trim().Length <= 100 && Id.Ok && Handle.Ok;

    public MakeOrg(Accounts all, TimeSpan? wait = null)
    {
        _all = all;
        Id = new(v => _by!.Api.Get($"/api/orgs/available?id={v.Enc()}&name={Name.Trim().Enc()}"), "This can’t be changed later.", wait);
        Id.Changed += Save;
        Handle.Changed += Save;
    }

    private static string NewKey() => $"org-{Guid.NewGuid()}";
    private void To(At at) { Now = at; Save(); Changed?.Invoke(); }
    private void Save()
    {
        if (_by is not null && Now != At.Own) _by.Prefs[Kept] = J.Obj(("key", Key), ("name", Name), ("org_id", Id.Value), ("typed", Id.Typed), ("handle", Handle.Value), ("logo_id", LogoId), ("logo", Logo), ("state", Now is At.Making ? "making" : Now is At.Ready ? "made" : null), ("account", Account));
    }
    /// <summary>It is being opened, or given up: the next one begins anew.</summary>
    public void Done() { if (_by is not null) _by.Prefs[Kept] = J.Null; }
    /// <summary>One that was made here is open: there is nothing left to go on with.</summary>
    public static void Opened(Accounts all, string? account) { foreach (var h in all.All) if (account is not null && h.Prefs[Kept].Said("account") == account) h.Prefs[Kept] = J.Null; }

    /// <summary>Begins, or goes on where it was.</summary>
    public void Start()
    {
        _by = _all.Individual;
        if (_by is null) { Now = At.Own; Changed?.Invoke(); return; }
        var was = _by.Prefs[Kept];
        if (was.Said("key") is not { } key) { Now = At.Details; Handle.Put(OrgId.Slug(AccountMenu.Bare(_by.Session.Current!.AccountId))); Changed?.Invoke(); return; }
        (Key, Name, LogoId, Logo, Account, Id.Typed) = (key, was.S("name"), was.Said("logo_id"), was.Said("logo"), was.Said("account"), was.B("typed"));
        var (id, handle, state) = (was.S("org_id"), was.S("handle"), was.Said("state"));
        Now = state switch { "making" => At.Making, "made" => At.Ready, _ => At.Details };
        Handle.Put(handle);
        Id.Put(id);
        Changed?.Invoke();
        if (Now == At.Making) _ = Make(true);
    }

    public void Called(string name) { Name = name; if (!Id.Typed) Id.Put(OrgId.Slug(name), true); Save(); }

    public async Task Photo(byte[] picture, string mime)
    {
        using var s = new MemoryStream(picture);
        var got = await _by!.Api.Upload("/api/orgs/logo", mime, "logo", s);
        (LogoId, Logo) = (got.Said("logo_id"), got.Said("url"));
        Save();
        Changed?.Invoke();
    }

    public void Next() { if (!Ok) return; (Name, Problem) = (Name.Trim(), null); To(At.Look); }
    public void Back() { Problem = null; To(At.Details); }

    /// <param name="asked">It was asked for before Beetle was closed: first, how far it is.</param>
    public async Task Make(bool asked = false)
    {
        var (by, name, id, handle) = (_by!, Name, Id.Value, Handle.Value);
        Problem = null;
        To(At.Making);
        try
        {
            if (asked)
                for (var i = 0; i < 20; i++)
                {
                    var far = await by.Api.Get($"/api/orgs/making?key={Key.Enc()}");
                    if (far.S("state") == "complete") { Made(far); return; }
                    if (far.S("state") == "none") break;
                    await Task.Delay(1500);
                }
            Made(await by.Api.Request("POST", "/api/orgs", J.Obj(("key", Key), ("org_id", id), ("name", name), ("handle", handle), ("logo_id", LogoId)), default, 120));
        }
        catch (ApiError e)
        {
            // Refused, so nothing was made: what is sent next is another one.
            if (!e.Soft) Key = NewKey();
            if (e.Code is "org_taken" or "handle_taken") { To(At.Details); (e.Code == "handle_taken" ? Handle : Id).Refuse(e.Saying); return; }
            Problem = e;
            To(At.Look);
        }
    }

    private void Made(J d)
    {
        (Name, Logo, Account) = (d["org"].Said("name") ?? Name, d["org"].Said("logo_url") ?? Logo, d["work_account"].Said("id") ?? $"c:{You}");
        To(At.Ready);
        _ = _all.Read(true);
    }
}
