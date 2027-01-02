namespace Beetle.App.Org;

/// <summary>
/// Coming into an organization, by a link or by an invitation. What it can see stands there before anything is agreed to. What
/// the page knows, and each state it can be in, is in Core/Org/JoinOrg.cs.
/// </summary>
/// <param name="at">This page, to come back to.</param>
/// <param name="link">What the link carries, or null.</param>
/// <param name="invite">Which invitation, or null.</param>
public sealed class JoinPage(string at, string? link, string? invite) : BeginPage
{
    private readonly JoinOrg _m = new(Here.Accounts, link, invite);
    private JoinOrg.At? _is;
    private readonly Border _you = new(), _wrong = new();
    private Press? _go;
    private bool _busy;

    protected override void Open()
    {
        _m.Changed += Draw;
        _m.Handle.Changed += Settle;
        Draw();
        _ = _m.Read();
    }
    public override void Gone() { _m.Changed -= Draw; _m.Handle.Changed -= Settle; _m.Dispose(); }

    private string Name => _m.Org?.Name ?? "an organization";
    private static FrameworkElement Face(Space s) => AccountsHere.Mark(s, 72).Left();
    private Press NotNow() => Begin.Big("Not now", Kind.Quiet, On.Close).Id("join-not-now");

    private void Draw()
    {
        // The form keeps what is typed while it is sent.
        if (_is == JoinOrg.At.Open && _m.Now == JoinOrg.At.Open) { Wrong(); Settle(); return; }
        _is = _m.Now;
        On.Back(null);
        switch (_m.Now)
        {
            case JoinOrg.At.Opening:
                Page(_m.Invited ? "Opening the invitation…" : "Opening the link…", new Dots().Left());
                break;
            case JoinOrg.At.Own:
                Page($"Join {Name} on Beetle", Col(20, _m.Org is null ? null : Head(), OrgParts.Lead("Links are for your individual account. Choose it on the next page: it has no organization after its name.")),
                    Begin.Big("Continue", Kind.Primary, () => SigningIn.Begin(null, true, at)).Id("join-own"), NotNow());
                break;
            case JoinOrg.At.Over:
                Page(_m.Invited ? "This invitation doesn’t work any more" : "This link doesn’t work any more", OrgParts.Lead("Ask whoever sent it for a new one."), Begin.Big("OK", Kind.Primary, On.Close).Id("join-over"));
                break;
            case JoinOrg.At.Other:
                Page("This invitation is for another account", OrgParts.Lead("Sign in with the account it was sent to."), Begin.Big("Use another account", Kind.Primary, () => SigningIn.Begin(null, true, at)).Id("join-other"), NotNow());
                break;
            case JoinOrg.At.Member:
                Page($"You’re in {Name} already", Face(_m.Org!), Begin.Big($"Open {Name}", Kind.Primary, () => { if (_m.Here is { } h) { if (h == Here.Hub) On.Close(); else Here.Accounts.Use(h); } else if (_m.Account is { } a) SigningIn.As(a, _m.Org!, $"Open {Name}"); }).Id("join-open"));
                break;
            case JoinOrg.At.Asked:
                Page("You asked to join", Col(20, Face(_m.Org!), OrgParts.Lead($"We’ve asked {Name}’s admins. {OrgWords.GuestWaits}")), Begin.Big("OK", Kind.Primary, On.Close),
                    Begin.Big("Take it back", Kind.Quiet).Does(async () => { await _m.No(); Say.Line("Taken back."); On.Close(); }).Id("join-back"));
                break;
            case JoinOrg.At.No: Page(OrgWords.NotLetIn(Name), OrgParts.Lead(OrgWords.NotLetInText), Begin.Big("OK", Kind.Primary).Does(async () => { await _m.No(); On.Close(); }).Id("join-no")); break;
            case JoinOrg.At.LetIn:
                Page($"{Name} lets you in", Col(20, Face(_m.Org!), OrgParts.Lead("Accept the invitation to open it.")), Begin.Big("Continue", Kind.Primary, () => On.Go($"org/invite/{_m.Invite!.Enc()}")).Id("join-let-in"), NotNow());
                break;
            case JoinOrg.At.Again:
                Page($"Join {Name} on Beetle", Col(20, _m.Org is null ? null : Head(), OrgParts.Lead(OrgWords.AskOnce), _m.Org is null ? null : OrgParts.TheySee(Name)), Begin.Big("Continue", Kind.Primary, () => SigningIn.Again(_m.With!, at)).Id("join-again"), NotNow());
                break;
            case JoinOrg.At.Open: Form(); break;
            case JoinOrg.At.In:
                Page($"You’re in {Name}", Col(20, Face(_m.Org!), OrgParts.Lead("Choose ", AccountMenu.Bare(_m.Account!), " on the next page to open it.")), Begin.Big("Continue", Kind.Primary, () => SigningIn.Begin(_m.Account, true, "org/in")).Id("join-in"));
                break;
            case JoinOrg.At.Failed:
                Page(_m.Invited ? "The invitation" : "The link", OrgParts.Failed(_m.Problem!, () => _ = _m.Read()), NotNow());
                break;
        }
    }

    private void Page(string title, FrameworkElement what, params FrameworkElement?[] acts)
    {
        On.Named(title);
        Box.Child = what;
        On.Foot(acts);
        if (acts is [Press first, ..]) first.Loaded += (_, _) => { if (!On.Over) first.Focus(); };
    }

    /// <summary>Who it is, who it comes from, and the teams it gives.</summary>
    private FrameworkElement Head() => Row(18, AccountsHere.Mark(_m.Org!, 72), OrgWords.From(_m.By, _m.Teams) is { Length: > 0 } from ? Text(from, 15, Skin.Second).Grow() : null);

    private void Form()
    {
        On.Named($"Join {Name} on Beetle");
        Box note = new() { Hint = "Who you are, or why you’d like to join", AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, MinHeight = 64, MaxLength = 200, VerticalContentAlignment = VerticalAlignment.Top };
        note.Called("A word to its admins").Id("join-note");
        var handle = _m.Invited ? null : new IdField(_m.Handle, "Your handle", "alex", "join-handle", "." + _m.Org!.OrgId);
        _you.Read();
        Box.Child = Col(18, Head(), handle, Fill(new Grid(), [_you]), _m.Asks ? Col(5, Small("A word to its admins"), note) : null, OrgParts.TheySee(Name), Fill(new Grid(), [_wrong]));
        _go = Begin.Big(_m.Asks ? "Ask to join" : $"Join {Name}", Kind.Primary).Id("join-go").Does(() => _m.Join(_m.Asks ? note.Text : null));
        handle?.Box.Done(_ => { if (_go.IsEnabled) _go.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)); });
        On.Foot(_go, NotNow(), _m.Invited ? Begin.Big("Decline", Kind.Quiet, () => Here.Do(Decline)).Id("join-decline") : null);
        _go.Loaded += (_, _) => { if (!On.Over && _m.Invited) _go.Focus(); };
        Wrong();
        Settle();
    }

    private void Wrong() => _wrong.Child = _m.Problem is { } e ? OrgParts.Told(e, _m.With, at) : null;

    private void Settle()
    {
        if (_is != JoinOrg.At.Open || _go is null) return;
        _go.IsEnabled = _m.Handle.Ok || _m.Busy;
        _you.Child = _m.Handle.Ok ? OrgParts.Said(15, "You’ll be ", _m.You, ".") : null;
    }

    private async Task Decline()
    {
        if (_busy || !await Here.Shell.Confirm($"Decline {Name}’s invitation?", "Whoever invited you sees that you said no. They can invite you again.", "Decline")) return;
        _busy = true;
        try { await _m.No(); Say.Line($"You declined {Name}’s invitation."); On.Close(); } finally { _busy = false; }
    }
}

/// <summary>"You're in Acme", once on this PC: with the silicons that are for them. While there are none the first page says so by itself.</summary>
public static class InNote
{
    private const string Kept = "org_in";

    /// <param name="joined">They come from joining. Otherwise it is asked whether they were let in lately, by an admin or on another device.</param>
    public static async Task Show(bool joined)
    {
        var hub = Here.Hub;
        // What they are in, and their silicons, are read with the rest of the account: on its first day here nothing is known yet.
        for (var i = 0; i < 40 && !hub.Repo.Loaded; i++) await Task.Delay(150);
        if (hub.Repo.Me?.Org is not { } org || hub.Prefs[Kept].Flag == true) return;
        if (!joined)
        {
            J got;
            try { got = await hub.Api.Get("/api/org"); } catch (ApiError) { return; }
            if (got["me"].S("role") == "owner" || When.Parse(got["me"].Said("joined_at")) is not { } at || at < DateTimeOffset.UtcNow.AddDays(-3)) { hub.Prefs[Kept] = true; return; }
        }
        if (Here.Hub != hub || Here.Shell.Begun is not null || hub.Prefs[Kept].Flag == true) return;
        hub.Prefs[Kept] = true;
        var some = hub.Repo.Items.Where(i => i is { IsSilicon: true, Unfinished: false }).Take(8).ToList();
        if (some.Count == 0) return;
        ISheet s = null!;
        s = Here.Shell.Sheet($"You’re in {org.Name}", Col(16, Text("These silicons are for you.", 15, Skin.Second),
            Fill(new Wrap { Gap = 6 }, some.Select(i => (UIElement)Tap(Col(8, new Avatar(i.Who, 56).Middle(), Text(i.Name, 13.5, null, null, false).AtMost(84).Middle()).Wide(88).Pad(4, 10), () => { s.Close(); Here.Shell.OpenChat(i.Key); }, 14).Called(i.Name).Id("in:" + i.Handle))),
            Btn("OK", Kind.Primary, null, () => s.Close()).Right().Id("in-ok")), 440);
    }
}

/// <summary>A QR code with the quiet edge a reader needs, its squares whole pixels (Core/Org/QrCode.cs).</summary>
public sealed class QrPicture : FrameworkElement
{
    private readonly bool[,]? _on;
    public QrPicture(string text, double size = 188) { (_on, Width, Height) = (QrCode.Of(text), size, size); SnapsToDevicePixels = true; }

    protected override void OnRender(DrawingContext d)
    {
        d.DrawRectangle(Brushes.White, null, new(0, 0, ActualWidth, ActualHeight));
        if (_on is null) return;
        var n = _on.GetLength(0);
        var dots = VisualTreeHelper.GetDpi(this).PixelsPerDip;
        var one = Math.Floor(ActualWidth * dots / (n + 2)) / dots;
        var from = Math.Round((ActualWidth - one * n) / 2 * dots) / dots;
        // Squares beside each other in one piece: no line shows between them.
        for (var y = 0; y < n; y++)
            for (int x = 0, w; x < n; x += w)
            {
                for (w = 1; x + w < n && _on[y, x + w] == _on[y, x]; w++) { }
                if (_on[y, x]) d.DrawRectangle(Brushes.Black, null, new(from + x * one, from + y * one, w * one, one));
            }
    }
}
