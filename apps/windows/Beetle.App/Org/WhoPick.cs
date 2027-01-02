using System.Windows.Automation;

namespace Beetle.App.Org;

/// <summary>
/// Who something in an organization is for: teams and people together, in one choice. The same for who can use a silicon, who may
/// see the Home and who is in a team. What can be chosen and what is found is in Core/Org/OrgPeople.cs.
/// </summary>
public static class PickSheet
{
    /// <summary>Null when they gave it up.</summary>
    public static Task<Chosen?> Who(string title, IReadOnlyList<Team> teams, IReadOnlyList<Member> people, Chosen had, Func<Member, string?>? always = null, string? text = null) =>
        Of(title, new Pick(Pick.Rows(teams, people, always), [.. had.Teams, .. had.People]), p => p.Chosen(had), text);

    /// <param name="title">What is asked.</param>
    /// <param name="pick">What there is, and what is chosen of it.</param>
    /// <param name="answer">The answer, when it is done.</param>
    /// <param name="text">What is worth knowing before.</param>
    /// <param name="done">The button's word.</param>
    public static async Task<T?> Of<T>(string title, Pick pick, Func<Pick, T> answer, string? text = null, string done = "Done") where T : class => await Ask(title, pick, text, done) ? answer(pick) : null;

    public static Task<bool> Ask(string title, Pick pick, string? text = null, string done = "Done", FrameworkElement? more = null)
    {
        var over = new TaskCompletionSource<bool>();
        ISheet s = null!;
        var (list, marks, lacks) = (Col(0).Id("pick-list"), new List<(PickRow Row, Press Press, Border Mark)>(), Small("", Skin.Bad).Read(true).Id("pick-lacks"));
        var box = new Box { Hint = pick.FindWords, Tag = "find" }.Id("pick-find").Show(pick.Many);
        var scroll = Scroll(list);
        scroll.MaxHeight = Math.Clamp(Here.Shell.ActualHeight - (text is null ? 270 : 330), 130, 420);

        void Marks()
        {
            foreach (var (row, press, mark) in marks)
            {
                var on = pick.In(row);
                mark.Child = on ? Icon("check", 13, row.Fixed ? Skin.Soft : Skin.White) : null;
                (mark.Background, mark.BorderBrush) = (!on ? Skin.White : row.Fixed ? Skin.Pressed : Skin.Primary, !on ? Skin.LineStrong : row.Fixed ? Skin.Pressed : Skin.Primary);
                AutomationProperties.SetItemStatus(press, on ? "Chosen" : "Not chosen");
            }
        }
        void Draw()
        {
            list.Children.Clear();
            marks.Clear();
            var kind = "";
            foreach (var r in pick.Shown)
            {
                if (r.Kind != kind) { kind = r.Kind; if (pick.Heading(kind) is { } words) list.Children.Add(Small(words).Pad(8, list.Children.Count == 0 ? 2 : 13, 0, 4)); }
                var mark = new Border { Width = 21, Height = 21, CornerRadius = new(pick.One ? 10.5 : 6.5), BorderThickness = new(1.5), VerticalAlignment = VerticalAlignment.Center };
                var press = Tap(Row(11, r.Kind == "teams" ? OrgBits.TeamFace(32) : new Avatar(r.Face ?? new Who(r.Id, r.Name), 32), Col(0, Text(r.Name, 14.5, null, null, false), r.About.Length == 0 ? null : Tiny(r.About)).Grow().At(v: VerticalAlignment.Center), mark).Pad(8, 6),
                    () => { pick.Press(r); lacks.Text = ""; Marks(); }, 10).Called(r.About.Length == 0 ? r.Name : $"{r.Name}, {r.About}").Id("pick:" + r.Id);
                // In whatever is chosen: read out as the others, and nothing to press.
                if (r.Fixed) (press.IsHitTestVisible, press.Focusable) = (false, false);
                marks.Add((r, press, mark));
                list.Children.Add(press);
            }
            if (marks.Count == 0) list.Children.Add(Small(pick.NoneWords).Pad(8, 12).Read().Id("pick-none"));
            Marks();
        }
        void Done()
        {
            if (pick.Lacks is { } words) { lacks.Text = words; return; }
            over.TrySetResult(true);
            s.Close();
        }

        box.Changes(v => { if (pick.Find == v) return; pick.Find = v; Draw(); scroll.ScrollToTop(); });
        box.PreviewKeyDown += (_, e) =>
        {
            if (e.Key == Key.Down) { e.Handled = true; marks.FirstOrDefault(m => !m.Row.Fixed).Press?.Focus(); }
            else if (e.Key == Key.Enter) { e.Handled = true; if (box.Text.IsBlank()) { if (Keyboard.Modifiers.HasFlag(ModifierKeys.Control)) Done(); } else if (pick.First()) { box.Text = ""; Draw(); } }
        };
        list.PreviewKeyDown += (_, e) =>
        {
            if (e.Key is not (Key.Down or Key.Up)) return;
            e.Handled = true;
            var all = marks.Where(m => !m.Row.Fixed).Select(m => m.Press).ToList();
            var at = all.FindIndex(p => p.IsKeyboardFocusWithin) + (e.Key == Key.Down ? 1 : -1);
            if (at < 0 && pick.Many) box.Focus(); else if (at >= 0 && at < all.Count) { all[at].Focus(); all[at].BringIntoView(); }
        };
        Draw();
        s = Here.Shell.Sheet(title, Col(12, text is null ? null : Text(text, 14.5, Skin.Second), box, scroll, more,
            Row(8, lacks.Grow(), Btn("Cancel", Kind.Second, null, () => s.Close()), Btn(done, Kind.Primary, null, Done).Id("pick-done"))), 460, () => over.TrySetResult(false));
        return over.Task;
    }

    /// <summary>What is chosen, as names that can be taken away one by one, and the button that opens the choice.</summary>
    /// <param name="chosen">Who.</param>
    /// <param name="teams">Every team they see.</param>
    /// <param name="people">Everybody they see.</param>
    /// <param name="add">The button's words.</param>
    /// <param name="open">Opens the choice.</param>
    /// <param name="set">What is left when one was taken away.</param>
    public static FrameworkElement Chips(Chosen chosen, IReadOnlyList<Team> teams, IReadOnlyList<Member> people, string add, Func<Task> open, Action<Chosen> set)
    {
        FrameworkElement Chip(FrameworkElement face, string name, string id) => Round(Row(6, face, Text(name, 13.5, null, null, false).AtMost(190),
            IconBtn("x", $"Take {name} away", () => set(chosen.Without(id)), 22, Skin.Soft).Changes().Id("without:" + id)), Skin.Muted, 9, new(5, 3, 3, 3));
        return Fill(new Wrap { Gap = 7 }, [
            .. chosen.Teams.Select(id => teams.FirstOrDefault(t => t.Id == id)).OfType<Team>().Select(t => (UIElement)Chip(OrgBits.TeamFace(20), t.Name, t.Id)),
            .. chosen.People.Select(id => people.FirstOrDefault(p => p.Uuid == id)).OfType<Member>().Select(p => (UIElement)Chip(new Avatar(p.Who, 20), p.Name, p.Uuid)),
            OrgBits.Act(add, open, "plus").Id("add-who")]);
    }
}

/// <summary>The three ways a silicon can be for people, as one question: where it is made, and in its settings.</summary>
public static class UseWays
{
    /// <param name="org">The organization.</param>
    /// <param name="silicon">The silicon's name. Empty while it has none.</param>
    /// <param name="use">What is chosen.</param>
    /// <param name="rest">What the organization has for new ones, where that is said to them.</param>
    /// <param name="teams">Every team they see.</param>
    /// <param name="people">Everybody they see.</param>
    /// <param name="maker">Who can use it because they made it.</param>
    /// <param name="set">Another choice.</param>
    public static FrameworkElement Draw(MyOrg org, string silicon, Use use, string? rest, IReadOnlyList<Team> teams, IReadOnlyList<Member> people, Maker? maker, Action<Use> set)
    {
        var name = silicon.OrNull() ?? "it";
        async Task Choose()
        {
            if (await PickSheet.Who($"Who can use {name}?", teams, people, use.Who, m => OrgWords.Always(m, maker)) is { } who && !(use.Way == "chosen" && who.Equals(use.Who))) set(Use.Only(who));
        }
        FrameworkElement Way(string? way, string title, string? about, FrameworkElement? more = null)
        {
            var on = use.Way == way;
            var b = Tap(Row(12, Icon(on ? "radio-button" : "circle", 20, on ? Skin.Ink : Skin.LineStrong, on), Col(1, Text(title, 14.5), about is null ? null : Small(about)).Grow().At(v: VerticalAlignment.Center)).Pad(14, 10), () =>
            {
                if (way == "chosen") Here.Do(Choose); else if (!on) set(way is null ? Use.Rest : Use.Everyone);
            }, 0).Called(about is null ? title : $"{title}. {about}").Changes().Id("use-" + (way ?? "rest"));
            AutomationProperties.SetItemStatus(b, on ? "Chosen" : "Not chosen");
            return more is null ? b : Col(0, b, more.Pad(46, 0, 14, 15));
        }
        return Card(Way(null, OrgWords.LikeTheRest(org.Name), OrgWords.Now(rest)), Way("everyone", OrgWords.EveryoneIn(org.Name), null),
            Way("chosen", OrgWords.OnlyWhoIChoose, null, use.Way != "chosen" ? null : Col(11, use.Who.Empty ? Small(OrgWords.NobodyYet(maker)) : null,
                PickSheet.Chips(use.Who, teams, people, "Add teams or people", Choose, who => set(Use.Only(who))), Small(OrgWords.OnlyThese(name, org.Name))))).Called("Who can use it").Id("use-ways");
    }
}

/// <summary>The same question where a silicon is made.</summary>
public sealed class UseField : Border
{
    private readonly Creating _m;
    private readonly MyOrg _org;
    private readonly OrgRead _read;
    private string _name = "";

    public UseField(Creating m, MyOrg org)
    {
        (_m, _org) = (m, org);
        _read = new(Here.Hub, new("org", "/api/org"), new("teams", "/api/org/teams"), new("members", "/api/org/members"));
        Loaded += (_, _) => { _read.Changed -= Draw; _read.Changed += Draw; m.Changed -= Renamed; m.Changed += Renamed; Draw(); };
        Unloaded += (_, _) => { _read.Changed -= Draw; m.Changed -= Renamed; };
        Draw();
        _ = _read.Again();
    }
    public void Close() => _read.Dispose();
    private void Renamed() { if (_name != _m.Name.Trim() && _m.Use.Way == "chosen") Draw(); }

    private void Draw()
    {
        _name = _m.Name.Trim();
        var people = Member.All(_read["members"]);
        var maker = Maker.Of(Here.Repo.Me?.Account?.Uuid, people, Here.Repo.Me?.Account?.Uuid);
        this.Swap(Col(7, Small("Who can use it?"), _read.State switch
        {
            OrgRead.At.Here => UseWays.Draw(_org, _name, _m.Use, _read["org"]["settings"].Said("use"), Team.All(_read["teams"]), people, maker, use => { _m.Use = use; Draw(); }),
            OrgRead.At.Reads => OrgView.Lines(3).Pad(0),
            _ => OrgParts.Failed(_read.Problem!, () => _ = _read.Again()),
        }, Small(OrgWords.AlwaysCan(maker)), Small($"{OrgWords.OneHome(_org.Name)} {OrgWords.TellOnly}")));
    }
}
