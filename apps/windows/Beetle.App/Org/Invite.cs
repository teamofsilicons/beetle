using System.Windows.Controls.Primitives;

namespace Beetle.App.Org;

/// <summary>
/// Inviting people into an organization: by email or id, line by line, or with a link. The same form stands on the page after an
/// organization was made, in its settings, and in a sheet anywhere else (<see cref="Ask"/>). What it knows is in Core/Org/Inviting.cs.
/// </summary>
public sealed class InviteBox : Border
{
    private readonly Inviting _m;
    private readonly string? _team;
    private readonly Border _part = new();
    private FrameworkElement? _mail, _link;
    private string _at;
    private int _links;

    /// <summary>How many went out, and links made.</summary>
    public int Went => _m.Went + _links;
    public event Action? Sent;

    /// <param name="hub">The account that invites.</param>
    /// <param name="open">"mail" or "link": which shows first.</param>
    /// <param name="team">The team it was opened from.</param>
    public InviteBox(Hub hub, string open = "mail", string? team = null)
    {
        (_m, _team, _at) = (new Inviting(hub, team), team, open);
        Child = Col(18, OrgParts.Tabs("How to invite", [("mail", "By email or id"), ("link", "With a link")], open, v => { _at = v; Show(); }), _part);
        Show();
        async void Teams() { await _m.LoadTeams(); if (_links == 0) _link = null; Lines(); if (_at == "link") Show(); }
        Teams();
    }

    public static Task<int> Ask(Hub hub, string? team = null, string open = "mail")
    {
        var done = new TaskCompletionSource<int>();
        var box = new InviteBox(hub, open, team);
        ISheet s = null!;
        s = Here.Shell.Sheet($"Invite people to {hub.Repo.Space.Name}", Col(18, box, Btn("Done", Kind.Second, null, () => s.Close()).Right().Id("invite-done")), 680, () => done.TrySetResult(box.Went));
        return done.Task;
    }

    private void Show() => _part.Child = _at == "mail" ? _mail ??= ByMail() : _link ??= WithLink();

    // ---------- by email or id ----------

    private readonly Flex _lines = Col(10);
    private readonly Border _wrong = new();
    private readonly Dictionary<InviteLine, Line_> _rows = [];
    private Press? _send, _more;

    private FrameworkElement ByMail()
    {
        _send = Btn(_m.Button, Kind.Primary).Id("invite-send").Does(async () =>
        {
            var was = _m.Went;
            await _m.Send();
            if (_m.Went > was) Sent?.Invoke();
            else if (_m.Open.FirstOrDefault(l => l.Problem is not null) is { } bad && _rows.TryGetValue(bad, out var row)) this.Later(row.Point);
        });
        _more = Btn("Add another", Kind.Quiet, "plus", () => { if (_m.Add() is { } l) this.Later(() => _rows[l].Begin()); }).Id("invite-more");
        _m.Changed += Lines;
        Lines();
        return Col(14, _lines, Row(8, _more, new Border().Grow(), _send), _wrong, Small(Inviting.Foot));
    }

    // Each line keeps its own fields while others come, go or are sent.
    private void Lines()
    {
        if (_send is null) return;
        var open = _m.Open.Count();
        foreach (var gone in _rows.Keys.Where(l => !_m.Lines.Contains(l)).ToList()) { _lines.Children.Remove(_rows[gone]); _rows.Remove(gone); }
        foreach (var l in _m.Lines)
        {
            if (!_rows.TryGetValue(l, out var row)) { _rows[l] = row = new Line_(_m, l, Settle, Next); _lines.Children.Add(row); }
            row.Draw(open == 1);
        }
        _more!.Show(_m.Lines.Count < Inviting.Most);
        _wrong.Child = _m.Problem is { } e ? OrgParts.Failed(e) : null;
        Settle();
    }
    private void Settle()
    {
        if (_send is null || _send.Busy) return;
        _send.IsEnabled = _m.Filled.Count > 0;
        ((Flex)_send.Content).Children.OfType<TextBlock>().Last().Text = _m.Button;
        _send.Called(_m.Button);
    }
    /// <summary>Return on a line: the next one, or, when there are several already, all of them go.</summary>
    private void Next(InviteLine at)
    {
        if (_m.Lines.Count > 1 || Keyboard.Modifiers.HasFlag(ModifierKeys.Control)) { _send!.RaiseEvent(new RoutedEventArgs(ButtonBase.ClickEvent)); return; }
        if (at.Lacks(_m.NeedsTeam) is not null) { _rows[at].Point(); return; }
        if (_m.Add() is { } l) this.Later(() => _rows[l].Begin());
    }

    /// <summary>One person: who, their handle, a team, and what they will be.</summary>
    private sealed class Line_ : Border
    {
        private readonly Inviting _m;
        private readonly InviteLine _l;
        private readonly Box _to = new() { Hint = "Email or c:id" }, _handle = new() { Hint = "handle", MaxLength = 80 };
        private readonly TextBlock _says = Small("", Skin.Bad);
        private readonly Border _team = new();
        private readonly Press _x;
        private readonly Grid _fields = new();
        private readonly FrameworkElement _id;
        private readonly Press? _role;
        private bool _setting, _sent;
        private int _teams = -1;

        public Line_(Inviting m, InviteLine l, Action settle, Action<InviteLine> next)
        {
            (_m, _l) = (m, l);
            _to.Called("Email or id").Id("invite-to");
            _handle.Called($"Their handle in {m.Org.Name}").Id("invite-handle");
            _to.Text = l.To;
            _handle.Text = l.Handle;
            _says.Read().Id("invite-says");
            _to.Changes(v =>
            {
                if (_setting) return;
                // A list pasted into one line becomes a line for each.
                if (v.Length > l.To.Length + 3 && v.AsSpan().IndexOfAny(" ,;\n\t") > 0 && m.Paste(l, v)) { Put(_to, l.To); Put(_handle, l.Handle); settle(); return; }
                l.Is(v);
                Put(_handle, l.Handle);
                Say_();
                settle();
            });
            _handle.Changes(v => { if (_setting) return; l.Called(v); if (l.Handle != v) Put(_handle, l.Handle); Say_(); settle(); });
            _to.Done(_ => next(l));
            _handle.Done(_ => next(l));
            _role = m.MayAdmin ? Choice([("", "Member"), ("admin", "Admin")], l.Admin ? "admin" : "", v => l.Admin = v == "admin").Called("Role").Id("invite-role") : null;
            _x = IconBtn("x", "Take this line away", () => m.Remove(l), 32, Skin.Second);
            _id = Row(5, _handle.Grow(), Text("." + m.Org.Id, 14, Skin.Soft, null, false).AtMost(110));
            _fields.SizeChanged += (_, _) => Lay();
            Lay();
            Child = Col(6, _fields, _says);
        }

        public void Begin() => _to.Focus();
        /// <summary>The keyboard goes to what is missing or wrong.</summary>
        public void Point() => (OrgId.IsWho(_l.To.Trim()) && !OrgId.Valid(_l.Handle) ? _handle : _to).Focus();
        private void Put(Box b, string v) { if (b.Text == v) return; _setting = true; b.Text = v; b.CaretIndex = v.Length; _setting = false; }
        private void Say_() { _says.Text = _l.Problem ?? ""; _says.Show(_l.Problem is not null); }

        /// <summary>In one row where there is room, in two where there isn't.</summary>
        private bool? _narrow;
        private void Lay()
        {
            var narrow = _fields.ActualWidth is > 0 and < 560;
            if (_narrow == narrow) return;
            _narrow = narrow;
            _fields.Children.Clear();
            _fields.ColumnDefinitions.Clear();
            _fields.RowDefinitions.Clear();
            void Put(UIElement? e, int row, int col, int span = 1) { if (e is null) return; Grid.SetRow(e, row); Grid.SetColumn(e, col); Grid.SetColumnSpan(e, span); _fields.Children.Add(e); }
            foreach (var w in narrow ? new[] { new GridLength(1, GridUnitType.Star), GridLength.Auto, GridLength.Auto, GridLength.Auto } : [new(1.5, GridUnitType.Star), new(1.2, GridUnitType.Star), GridLength.Auto, GridLength.Auto, GridLength.Auto]) _fields.ColumnDefinitions.Add(new() { Width = w });
            if (narrow) { _fields.RowDefinitions.Add(new() { Height = GridLength.Auto }); _fields.RowDefinitions.Add(new() { Height = GridLength.Auto }); }
            _id.Margin = narrow ? new(0, 6, 0, 0) : new(8, 0, 0, 0);
            _team.Margin = new(8, narrow ? 6 : 0, 0, 0);
            if (_role is not null) _role.Margin = new(8, narrow ? 6 : 0, 0, 0);
            _x.Margin = new(4, 0, 0, 0);
            Put(_to, 0, 0, narrow ? 3 : 1);
            Put(_x, 0, narrow ? 3 : 4);
            Put(_id, narrow ? 1 : 0, narrow ? 0 : 1);
            Put(_team, narrow ? 1 : 0, narrow ? 1 : 2);
            Put(_role, narrow ? 1 : 0, 3);
            if (narrow && _role is not null) { Grid.SetColumn(_role, 2); Grid.SetColumnSpan(_role, 2); }
        }

        /// <param name="alone">The only line there is can't be taken away.</param>
        public void Draw(bool alone)
        {
            if (_sent) return;
            if (_l.Sent)
            {
                // It went out: what is left of the line says to whom, and has the link to send it by hand.
                _sent = true;
                Child = Round(Row(12, Icon("check-circle", 19, Skin.Good, true), Col(0, Text(_l.To.Trim(), 14.5, null, FontWeights.Medium, false), Tiny($"{_l.Handle}.{_m.Org.Id}")).Grow(),
                    _l.Url is { } url ? Btn("Copy link", Kind.Second, null, () => LinkBox.Copy(url)) : Small("Sent")), Skin.GoodSoft, 12, new(13, 7, 8, 7)).Called($"Sent to {_l.To.Trim()}").Id("invite-sent").Read();
                return;
            }
            Put(_to, _l.To);
            Put(_handle, _l.Handle);
            _x.Show(!alone);
            if (_teams != _m.Teams.Count)
            {
                _teams = _m.Teams.Count;
                _team.Child = _teams == 0 ? null : Choice([.. _m.NeedsTeam ? [] : new[] { ("", "No team") }, .. _m.Teams.Select(t => (t.Id, t.Name))], _l.Team ?? (_m.NeedsTeam ? null : ""), v => { _l.Team = v.OrNull(); if (_l.Problem == "Choose a team.") _l.Is(_l.To); Say_(); }, "Team").AtMost(150).Called("Team").Id("invite-team");
            }
            Say_();
        }
    }

    // ---------- with a link ----------

    private FrameworkElement WithLink()
    {
        var choices = new LinkChoices(null, _m.NeedsTeam, _m.Teams, _team);
        var wrong = new Border();
        var make = Btn("Make link", Kind.Primary).Id("link-make");
        make.Does(async () =>
        {
            wrong.Child = null;
            try
            {
                var link = new OrgLink(await _m.Hub.Api.Post("/api/org/links", choices.Json(DateTimeOffset.UtcNow)));
                _links++;
                _link = Col(16, LinkBox.Made(link, _m.Org.Name), Btn("Make another", Kind.Quiet, "plus", () => { _link = null; Show(); }).Left().Id("link-another"));
                Show();
                Sent?.Invoke();
            }
            catch (ApiError e) { wrong.Child = OrgParts.Failed(e); }
        });
        make.IsEnabled = choices.Ok;
        return Col(14, LinkBox.Choose(choices, null, _m.Teams, _m.NeedsTeam, _m.Org.Name, () => make.IsEnabled = choices.Ok), make.Right(), wrong);
    }
}

/// <summary>A link that lets people in: what is chosen for it, and the link itself.</summary>
public static class LinkBox
{
    public static void Copy(string url) { if (Pasteboard.Put(url)) Say.Line("Link copied."); }

    /// <summary>What it gives, until when, for how many, and whether whoever made it lets each one in.</summary>
    /// <param name="c">What is chosen.</param>
    /// <param name="link">One that is changed, or null for a new one.</param>
    /// <param name="teams">The teams it can give, or null where a link gives none: one for a single silicon.</param>
    /// <param name="needsTeam">It has to give one of them.</param>
    /// <param name="name">The organization.</param>
    /// <param name="changed">Something else is chosen.</param>
    public static Border Choose(LinkChoices c, OrgLink? link, IReadOnlyList<TeamPick>? teams, bool needsTeam, string name, Action changed)
    {
        FrameworkElement Line(string title, string? about, params UIElement?[] end) => Row(12, Col(1, Text(title, 14.5), about is null ? null : Small(about)).Grow().At(v: VerticalAlignment.Center), Row(8, end)).Pad(14, 9, 10, 9).With(l => l.MinHeight = 34);
        var day = new Border();
        void Day() => day.Child = c.Ends == "date" ? DayBtn(c.Date, d => { c.Date = d; Day(); changed(); }) : null;
        var many = new Border();
        void Many()
        {
            if (!c.Limited) { many.Child = null; return; }
            var n = new Box { Text = $"{c.Max}", MaxLength = 5, Width = 72, TextAlignment = TextAlignment.Right }.Called("How many people").Id("link-max");
            n.PreviewTextInput += (_, e) => e.Handled = !e.Text.All(char.IsAsciiDigit);
            n.Changes(v => { c.Max = int.TryParse(v, out var x) ? x : 0; changed(); });
            many.Child = n;
        }
        Day();
        Many();
        return Card(
            teams is null ? null : Col(9, Col(1, Text("What it gives", 14.5), Small(needsTeam ? "A place in one of your teams, always as a member." : $"{name}, always as a member.{(teams.Count > 0 ? " You can add teams." : "")}")),
                teams.Count == 0 ? null : Chips(teams, c.Teams, changed)).Pad(14, 11, 12, teams.Count == 0 ? 9 : 12),
            Line("It ends", null, day, Choice(LinkChoices.Lengths(link), c.Ends, v => { c.Ends = v; Day(); changed(); }).Called("When it ends").Id("link-ends")),
            Line("How many people", null, many, Choice([("", "Any number"), ("n", "Only…")], c.Limited ? "n" : "", v => { c.Limited = v == "n"; Many(); changed(); if (many.Child is Box b) b.Later(() => { b.Focus(); b.SelectAll(); }); }).Called("For how many people").Id("link-many")),
            Line("Ask me first", "You let in each person yourself.", Toggle(c.Ask, on => { c.Ask = on; changed(); }, "Ask me first").Id("link-asks"))).Id("link-choices");
    }

    /// <summary>Teams to put somebody in: each is pressed to be in or out.</summary>
    public static FrameworkElement Chips(IReadOnlyList<TeamPick> teams, HashSet<string> chosen, Action changed, string name = "Teams") => Fill(new Wrap { Gap = 6 }, teams.Select(t =>
    {
        var b = new ToggleChip(t.Name, chosen.Contains(t.Id)).Id("chip:" + t.Id);
        b.Click += (_, _) => { if (!chosen.Remove(t.Id)) chosen.Add(t.Id); b.On = chosen.Contains(t.Id); changed(); };
        return (UIElement)b;
    })).Called(name);

    /// <summary>A day, chosen from a calendar: from tomorrow on, for as long as a link may last.</summary>
    private static Press DayBtn(DateTime at, Action<DateTime> pick)
    {
        var b = Btn(at.ToString("d MMMM"), Kind.Second, "calendar-blank").Called($"The day it ends, {at:d MMMM}").Id("link-day");
        b.Click += (_, _) =>
        {
            if (JustShut(b)) return;
            var cal = new Calendar { DisplayDateStart = DateTime.Today.AddDays(1), DisplayDateEnd = DateTime.Today.AddDays(90), SelectedDate = at, DisplayDate = at };
            var pop = new Popup { StaysOpen = false, Child = Round(Scroll(cal), Skin.White, 12, new(4), Skin.Line) };
            cal.SelectedDatesChanged += (_, _) => { pop.IsOpen = false; if (cal.SelectedDate is { } d) pick(d); };
            pop.ShutWith(Popup.IsOpenProperty, b);
            Float.Open(pop, b, new());
        };
        return b;
    }

    /// <summary>The link itself, to copy, with what it gives below.</summary>
    public static FrameworkElement Made(OrgLink link, string name)
    {
        var box = new Box { Text = link.Url, IsReadOnly = true, FontFamily = Skin.Mono, FontSize = 13 }.Called($"The link to {name}").Id("link-made");
        box.GotKeyboardFocus += (_, _) => box.SelectAll();
        var code = new Border();
        Press show = null!;
        show = Btn("QR code", Kind.Second, "qr-code", () =>
        {
            code.Child = code.Child is null ? Round(new QrPicture(link.Url).Called($"QR code of the link to {name}"), Skin.White, 14, new(14), Skin.Line).Left().Pad(0, 12, 0, 0) : null;
            System.Windows.Automation.AutomationProperties.SetItemStatus(show, code.Child is null ? "Closed" : "Open");
        }).Id("link-qr");
        return Col(0, Row(8, box.Grow(), Btn("Copy", Kind.Primary, "copy", () => Copy(link.Url)).Id("link-copy")), Small(link.About(DateTimeOffset.UtcNow)).Pad(2, 8, 0, 12), show.Left(), code);
    }
}

/// <summary>A small button that is on or off.</summary>
public sealed class ToggleChip : Press
{
    private bool _on;
    private readonly string _words;
    public bool On { get => _on; set { _on = value; Draw(); } }
    public ToggleChip(string words, bool on)
    {
        (_words, _on, Padding, MinHeight, BorderThickness) = (words, on, new(11, 0, 11, 0), 30, new(1));
        this.Called(words);
        Draw();
    }
    private void Draw()
    {
        (Background, Hover, BorderBrush) = _on ? (Skin.AccentSoft, Skin.AccentSoft, Skin.AccentLine) : (Skin.White, Skin.Muted, Skin.Line);
        Content = Row(6, _on ? Icon("check", 13, Skin.AccentStrong) : null, Text(_words, 13.5, _on ? Skin.AccentStrong : Skin.Ink, FontWeights.Medium, false).AtMost(220));
        System.Windows.Automation.AutomationProperties.SetItemStatus(this, _on ? "On" : "Off");
    }
}
