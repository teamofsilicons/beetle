namespace Beetle.App.Org;

/// <summary>
/// Making an organization: what it is called, a look at it before it is made, and the one tap at Silicon Accounts that opens it.
/// What it knows is in Core/Org/MakeOrg.cs, which keeps what was typed.
/// </summary>
public sealed class MakePage : BeginPage
{
    private readonly MakeOrg _m = new(Here.Accounts);
    private MakeOrg.At? _is;

    protected override void Open()
    {
        _m.Changed += Draw;
        _m.Start();
        // None is known here yet: Beetle is asked once whether there is one after all.
        if (_m.Now == MakeOrg.At.Own) { Here.Accounts.Changed += Look; _ = Here.Accounts.Read(); }
    }
    public override void Gone() { _m.Changed -= Draw; Here.Accounts.Changed -= Look; }
    private void Look() { if (_m.Now != MakeOrg.At.Own || Here.Accounts.Individual is null) return; Here.Accounts.Changed -= Look; _m.Start(); }

    private void Away() { if (On.Closable) On.Close(); else On.Go("start"); }

    private void Draw()
    {
        if (_is == _m.Now && _m.Problem is null) { Settle(); return; }
        _is = _m.Now;
        switch (_m.Now)
        {
            case MakeOrg.At.Own: Own(); break;
            case MakeOrg.At.Details: Details(); break;
            case MakeOrg.At.Look: LookAt(); break;
            case MakeOrg.At.Making: Making(); break;
            case MakeOrg.At.Ready: Ready(); break;
        }
    }

    private void Own()
    {
        On.Named("Make an organization");
        On.Back(Away);
        Box.Child = OrgParts.Lead("New organizations are made from your individual account. Choose it on the next page: it has no organization after its name.");
        On.Foot(Begin.Big("Continue", Kind.Primary, () => SigningIn.Begin(null, true, "org/new")).Id("org-own"));
    }

    // ---------- what it is called ----------

    private Press? _next;
    private LogoPick? _logo;
    private IdField? _handle;
    private readonly Border _you = new();

    private void Settle()
    {
        if (_is != MakeOrg.At.Details || _next is null) return;
        _next.IsEnabled = _m.Ok;
        _logo!.Show(_m.Space);
        _handle!.After = "." + (_m.Id.Value.OrNull() ?? "acme");
        _you.Child = _m.Handle.Ok && _m.Id.Value.Length > 0 ? OrgParts.Said(14.5, "You’ll be ", _m.You, ".") : null;
    }

    private void Details()
    {
        On.Named("Make an organization");
        On.Back(Away);
        var name = new Box { Text = _m.Name, Hint = "Acme", FontSize = 17, MaxLength = 100 }.Called("Name").Id("org-name");
        name.Changes(v => { _m.Called(v); Settle(); });
        _logo = new LogoPick(_m.Space, _m.Photo, _m.By);
        var id = new IdField(_m.Id, "Organization id", "acme", "org-id");
        _handle = new IdField(_m.Handle, "Your handle", "alex", "org-handle", ".acme");
        _next = Begin.Big("Next", Kind.Primary, _m.Next).Id("org-next");
        foreach (var b in new[] { name, id.Box, _handle.Box }) b.Done(_ => { if (_m.Ok) _m.Next(); });
        _m.Id.Changed -= Settle;
        _m.Handle.Changed -= Settle;
        _m.Id.Changed += Settle;
        _m.Handle.Changed += Settle;
        _you.Read();
        var me = _m.By == Here.Hub ? null : AccountMenu.Bare(_m.By!.Session.Current!.AccountId);
        Box.Child = Col(18, Row(22, _logo, Col(5, Small("Name"), name).Grow().At(v: VerticalAlignment.Center)), id, _handle, Fill(new Grid(), [_you]),
            me is null ? null : Small($"New organizations are made from your individual account, {me}."));
        On.Foot(_next);
        name.Loaded += (_, _) => (_m.Id.Tone == Tone.Bad && _m.Id.Value.Length > 0 ? id.Box : _m.Handle.Tone == Tone.Bad && _m.Handle.Value.Length > 0 ? _handle.Box : name).Focus();
        Settle();
    }

    // ---------- before it is made, and while ----------

    /// <summary>Nothing is made before this was read: an id is for good.</summary>
    private void LookAt()
    {
        On.Named($"Make {_m.Name}?");
        On.Back(_m.Back);
        FrameworkElement Fact(string icon, FrameworkElement words) => Row(13, Icon(icon, 19, Skin.Soft).Top().Pad(0, 1, 0, 0), words.Grow());
        Box.Child = Col(22, OrgParts.Look(_m.Space), Col(14,
                Fact("user", OrgParts.Said(15, "You’ll be ", _m.You, ", its owner.")),
                Fact("house-simple", OrgParts.Said(15, $"It gets a Home and silicons of its own. They belong to {_m.Name}, not to you.")),
                Fact("chat-circle", OrgParts.Said(15, $"Chats in {_m.Name} are separate from your own.")),
                Fact("lock-simple", OrgParts.Said(15, $"The id {_m.Id.Value} can’t be changed."))).Id("org-facts"),
            _m.Problem is { } e ? OrgParts.Told(e, _m.By, "org/new") : null);
        var go = Begin.Big($"Make {_m.Name}", Kind.Primary, () => _ = _m.Make()).Id("org-make");
        On.Foot(go);
        go.Loaded += (_, _) => go.Focus();
    }

    private void Making()
    {
        On.Named($"Making {_m.Name}…");
        On.Back(null);
        On.Foot();
        Box.Child = Col(20, OrgParts.Look(_m.Space), Row(10, new Dots(), Small("This takes a few seconds.")).Left());
    }

    private void Ready()
    {
        On.Named($"{_m.Name} is ready");
        On.Back(null);
        Box.Child = Col(20, OrgParts.Lead("Choose ", AccountMenu.Bare(_m.Account!), " on the next page."), OrgParts.Look(_m.Space));
        var go = Begin.Big("Continue", Kind.Primary, () => SigningIn.Begin(_m.Account, true, "org/welcome")).Id("org-open");
        // It stays in the list of their organizations, and is opened from there another time.
        On.Foot(go, Begin.Big("Not now", Kind.Quiet, () => { _m.Done(); Away(); }));
        go.Loaded += (_, _) => go.Focus();
    }
}

/// <summary>Who else is in it: the first thing in an organization that was just made.</summary>
public sealed class WhoElsePage : BeginPage
{
    public override double Wide => 720;
    public override bool Grows => true;

    protected override void Open()
    {
        if (Here.Repo.Me?.Org is not { } org) { On.Later(On.Close); return; }
        On.Named($"Who else is in {org.Name}?");
        var invite = new InviteBox(Here.Hub);
        void Foot() => On.Foot(Begin.Big(invite.Went > 0 ? "Done" : "Skip for now", invite.Went > 0 ? Kind.Primary : Kind.Second, On.Close).Id("who-done"));
        invite.Sent += Foot;
        Box.Child = invite;
        Foot();
    }
}
