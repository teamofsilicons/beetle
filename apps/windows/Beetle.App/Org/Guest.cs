namespace Beetle.App.Org;

/// <summary>An invitation to talk to one silicon, from one's own account. What it knows and each state it can be in is in Core/Org/GuestInvite.cs.</summary>
public sealed class GuestPage(string token) : BeginPage
{
    private readonly GuestInvite _m = new(Here.Hub, token);
    private GuestInvite.At? _is;
    private bool _went;
    private readonly Border _wrong = new();

    protected override void Open() { _m.Changed += Draw; Draw(); _ = _m.Read(); }
    public override void Gone() { _m.Changed -= Draw; _m.Dispose(); }

    private Press Close_(string words, string id, Kind kind = Kind.Primary) => Begin.Big(words, kind, On.Close).Id(id);
    private void Chat() { var key = "s:" + _m.Handle; On.Close(); Here.Shell.OpenChat(key); }

    /// <summary>Its face, and whose it is.</summary>
    private FrameworkElement Head() => Row(18, new Avatar(_m.Silicon!, 72), Col(3, Ai.Beside(Text(_m.Name, 17, null, FontWeights.SemiBold), _m.Silicon), _m.Org is { } o ? Row(7, AccountsHere.Mark(o, 20), Text($"A silicon of {o.Name}", 15, Skin.Second).Grow()) : null).Grow().At(v: VerticalAlignment.Center)).Id("guest-head");

    private void Draw()
    {
        if (_is == GuestInvite.At.Open && _m.Now == GuestInvite.At.Open) { Wrong(); return; }
        _is = _m.Now;
        switch (_m.Now)
        {
            case GuestInvite.At.Opening: Page("Opening the link…", new Dots().Left()); break;
            case GuestInvite.At.Over: Page("This link doesn’t work any more", OrgParts.Lead("Ask whoever sent it for a new one."), Close_("OK", "guest-over")); break;
            case GuestInvite.At.Failed: Page("The link", OrgParts.Failed(_m.Problem!, () => _ = _m.Read()), Close_("Not now", "guest-not-now", Kind.Quiet)); break;
            // They pressed Accept: the chat is what comes next.
            case GuestInvite.At.In when _went: Chat(); break;
            case GuestInvite.At.In: Page(_m.Theirs ? $"{_m.Name} is yours" : $"You can talk to {_m.Name}", Head(), Begin.Big($"Open {_m.Name}", Kind.Primary, Chat).Id("guest-open")); break;
            case GuestInvite.At.Asked: _went = false; Page($"You asked to talk to {_m.Name}", Col(20, Head(), OrgParts.Lead(OrgWords.GuestWaits)), Close_("OK", "guest-asked"),
                Begin.Big("Take it back", Kind.Quiet).Does(async () => { await _m.No(); Say.Line("Taken back."); On.Close(); }).Id("guest-back")); break;
            case GuestInvite.At.No: Page(OrgWords.NoGuest(_m.Name), Col(20, Head(), OrgParts.Lead(OrgWords.NoGuestText)), Begin.Big("OK", Kind.Primary).Does(async () => { await _m.No(); On.Close(); }).Id("guest-no")); break;
            case GuestInvite.At.NotYours: Page($"You’re in {_m.Org!.Name}, but {_m.Name} isn’t for you yet", Col(20, Head(), OrgParts.Lead($"Ask an owner or admin of {_m.Org.Name} to let you use {_m.Name}.")), Close_("OK", "guest-not-yours")); break;
            case GuestInvite.At.Open: Form(); break;
        }
    }

    private void Page(string title, FrameworkElement what, params FrameworkElement?[] acts)
    {
        On.Named(title);
        Box.Child = what;
        On.Foot(acts);
        if (acts is [Press first, ..]) first.Loaded += (_, _) => { if (!On.Over) first.Focus(); };
    }

    private void Form()
    {
        Box? note = _m.Asks ? new() { Hint = "Who you are, or why you’d like to talk to it", AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, MinHeight = 64, MaxLength = 200, VerticalContentAlignment = VerticalAlignment.Top } : null;
        note?.Called("A word to who lets you in").Id("guest-note");
        Page(_m.Title, Col(18, Head(), _m.About.IsBlank() ? null : Text(_m.About, 15), Text(_m.What, 14.5, Skin.Second),
            _m.Org is { } o ? Round(Col(8, Text($"What {o.Name} can see", 15, null, FontWeights.SemiBold), Text(OrgWords.SeenOfGuest(o.Name, _m.Name), 14).With(t => t.LineHeight = 20)), Skin.White, 16, new(20, 17, 20, 19), Skin.Line).Id("they-see") : null,
            note is null ? null : Col(5, Small("A word to who lets you in"), note), Fill(new Grid(), [_wrong])),
            Begin.Big(_m.Asks ? "Ask to be let in" : "Accept", Kind.Primary).Id("guest-go").Does(() => { _went = true; return _m.Accept(note?.Text); }), Close_("Not now", "guest-not-now", Kind.Quiet), ReportSheet.Quiet(About.Invite($"{Here.Api.Base}/#/invite/{token}")));
        Wrong();
    }
    private void Wrong() => _wrong.Child = _m.Problem is { } e ? OrgParts.Failed(e, null) : null;
}
