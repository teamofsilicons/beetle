using System.Windows.Documents;

namespace Beetle.App.Talk;

/// <summary>
/// A group's page, beside its chat: its picture, name and what it is about, calling it, its people and who is there now,
/// its link and who asks to come in, what was shared and pinned, muting it, who may change what, leaving it and ending it.
/// Each part shows only what the one who looks may do; Beetle says what that is. The same order and words as in every
/// Beetle app (web/group.js).
/// </summary>
public sealed class GroupPage : Border
{
    private const int First = 8, Many = 12;      // people shown before "Show all", and how many there are before they can be searched

    private readonly ChatView _v;
    private readonly Border _top = new(), _waiting = new(), _people = new(), _linkAt = new(), _shared = new(), _rest = new();
    private readonly Box _find = new() { Hint = "Search people" };
    private GroupLink? _link;
    /// <summary>Who has it open now, and what a silicon among them is doing ("" when it says nothing).</summary>
    private Dictionary<string, string> _here = [];
    private List<Attachment> _recent = [];
    private ChatInfo? _seen;
    private bool _all, _films, _writing;

    private Core.Chat C => _v.Chat;
    private string At => $"/api/chats/{C.Cid!.Enc()}";
    private static Features Can => Here.Repo.Features;

    public GroupPage(ChatView v)
    {
        _v = v;
        _find.Changes(_ => People());
        Child = Scroll(Col(0, _top, _waiting, Section("People"), _find.Pad(0, 0, 0, 8), _people, _linkAt, _shared, _rest).Pad(16, 6, 16, 28));
        void OnChat(Part p) { if (p.HasFlag(Part.Header) && C.Info != _seen) Draw(); }
        Loaded += (_, _) => { C.Changed -= OnChat; C.Changed += OnChat; C.Interface.Changed -= Rest; C.Interface.Changed += Rest; Draw(); Look(); Recent(); Films(); };
        Unloaded += (_, _) => { C.Changed -= OnChat; C.Interface.Changed -= Rest; };
        Media.Every(TimeSpan.FromSeconds(30), this, Look);
        _ = C.LoadInfo();
    }

    // ---------- reading ----------

    private void Draw()
    {
        _seen = C.Info;
        Top(); Waiting(); People(); Link(); Shared(); Rest();
        if (C.Info?.More.May?.Invite == true) Here.Do(ReadLink); else if (_link is not null) { _link = null; Waiting(); Link(); }
    }

    private async Task ReadLink()
    {
        try { _link = new GroupLink(await Here.Api.Get($"{At}/link")); } catch (ApiError) { return; }
        Waiting();
        Link();
    }

    private async void Look()
    {
        if (C.Cid is null || C.Info is { More.May: null }) return;
        try { _here = (await Here.Api.Get($"{At}/here"))["items"].Items.GroupBy(x => x.S("id")).ToDictionary(g => g.Key, g => g.First().S("doing")); } catch (ApiError) { return; }
        Top();
        People();
    }

    private async void Recent()
    {
        if (!Can.Shared) return;
        try { _recent = (await C.Page("shared", "kind=files", null)).Item1.SelectMany(e => e.Attachments).Where(a => a.Kind == "image" && a.Url.Length > 0).Take(4).ToList(); } catch (ApiError) { return; }
        Shared();
    }

    private async void Films() { _films = await Here.Calls.Films(C.Key); if (_films) Top(); }

    // ---------- changing ----------

    /// <summary>The page is drawn again once Beetle has taken the change. What it refuses is said by whoever asked.</summary>
    private async Task Change(Task<J> what, string? ok = null)
    {
        var j = await what;
        if (j.B("left")) { Here.Shell.LeaveChat(C.Key); await Here.Repo.LoadRail(); return; }
        if (ok is not null) Say.Line(ok);
        await C.LoadInfo();
        await Here.Repo.LoadRail();
    }
    private void Do(Func<Task<J>> what, string? ok = null) => Here.Do(() => Change(what(), ok));

    private async Task Ask(string title, string words, string yes, Func<Task> go, bool danger = true) { if (await Here.Shell.Confirm(title, words, yes, danger)) await go(); }

    private async Task Relink(Task<J> what, string? ok = null)
    {
        _link = new GroupLink(await what);
        if (ok is not null) Say.Line(ok);
        Waiting();
        Link();
    }

    private async Task CopyLink()
    {
        if (_link?.Link is null) await Relink(Here.Api.Post($"{At}/link"));
        if (_link?.Link is not { } l) return;
        try { Clipboard.SetText(l); Say.Line("Link copied"); } catch (System.Runtime.InteropServices.COMException) { Say.Line("The clipboard is busy. Try again."); }
    }

    // ---------- who it is ----------

    private void Top()
    {
        if (_writing || C.Info is not { } i) { if (C.Info is null) _top.Child = new Dots { HorizontalAlignment = HorizontalAlignment.Center, Height = 90 }; return; }
        FrameworkElement face = new Avatar(C.Who with { Pfp = i.Pfp }, 104);
        if (i.MayPicture())
        {
            var badge = Round(Icon("camera", 17), Skin.White, 16, null, Skin.Line).Wide(32).Tall(32).At(HorizontalAlignment.Right, VerticalAlignment.Bottom).With(b => b.Margin = new(0, 0, -5, -5));
            face = Tap(Fill(new Grid(), [face, badge]), () => GroupPicture.Open(C, j => Change(j, "Picture changed"), j => Change(j, "Picture removed")), 30).Tip("Change the picture").Id("group-picture");
        }
        var n = Row(8, Small(i.Number().Words, null, false), _here.Count > 1 ? Row(5, Round(null, Skin.Good, 4).Wide(7).Tall(7).At(v: VerticalAlignment.Center), Small($"{_here.Count} here now", Skin.Good, false)) : null).Middle();
        var acts = new System.Windows.Controls.Primitives.UniformGrid { Rows = 1, Margin = new(-4, 16, -4, 0) };
        void Act(string icon, string words, Action go) => acts.Children.Add(Tap(Col(4, Icon(icon, 20, Skin.AccentStrong).Middle(), Text(words, 13, null, null, false).Middle()).Pad(0, 9), go, 12).With(b => { b.Background = Skin.AccentSoft; b.Hover = Skin.Of(0xE0E8FD); b.Margin = new(4, 0, 4, 0); }).Called(words));
        Act("phone", "Call", () => _v.Call());
        if (_films) Act("video-camera", "Video", () => _v.Call(true));
        if (Can.Search) Act("magnifying-glass", "Search", () => _v.Side("search"));
        if (i.MayInvite()) Act("user-plus", "Add", AddPeople); else if (Can.Shared) Act("images", "Shared", () => _v.Side("shared"));
        _top.Swap(Col(0, face.Middle(), Said(i.Title, "Name", 22, FontWeights.SemiBold, Skin.Ink, 120, i.MayName(), "", "Name", false, v => Here.Api.Patch(At, J.Obj(("title", v)))).Pad(0, 12, 0, 0),
            i.MayDescribe() || !i.Description.IsBlank() ? Said(i.Description, "Description", 14.5, FontWeights.Normal, Skin.Second, 4000, i.MayDescribe(), "Add a description", "What is this group about?", true, v => Here.Api.Patch(At, J.Obj(("description", (J?)v)))) : null,
            n.Pad(0, 5, 0, 0), acts));
    }

    /// <summary>A name or a few lines that are pressed to be changed where they stand: Return saves, Esc puts back what was there.</summary>
    private FrameworkElement Said(string value, string name, double size, FontWeight weight, Brush ink, int most, bool may, string empty, string hint, bool lines, Func<string, Task<J>> save)
    {
        var words = Text(value.OrNull() ?? empty, size, value.IsBlank() ? Skin.Soft : ink, weight).With(t => t.TextAlignment = TextAlignment.Center);
        if (!may) return words.Middle().Pad(10, 4);
        words.Inlines.Add(new InlineUIContainer(Icon("pencil-simple", 14, Skin.Faint).Pad(7, 0, 0, 0)) { BaselineAlignment = BaselineAlignment.Center });
        var at = new Border();
        at.Child = Tap(words, null, 9, new(10, 4, 10, 4)).Middle().Tip($"Change the {name.ToLowerInvariant()}").With(b => b.Click += (_, _) =>
        {
            _writing = true;
            var box = new Box { Text = value, Hint = hint, MaxLength = most, FontSize = size, FontWeight = weight, TextAlignment = TextAlignment.Center, TextWrapping = lines ? TextWrapping.Wrap : TextWrapping.NoWrap, MaxHeight = 180 }.Called(name);
            void End(bool keep)
            {
                if (!_writing) return;
                _writing = false;
                var v = box.Text.Trim();
                if (!keep || v == value || (!lines && v.Length == 0)) { Top(); return; }
                words.Text = v.OrNull() ?? empty;
                at.Child = words;
                Here.Do(async () => { try { await Change(save(v)); } finally { Top(); } });
            }
            box.PreviewKeyDown += (_, e) => { if (e.Key == Key.Escape) { e.Handled = true; End(false); } else if (e.Key == Key.Enter && Keyboard.Modifiers != ModifierKeys.Shift) { e.Handled = true; End(true); } };
            box.LostKeyboardFocus += (_, _) => End(true);
            at.Child = box;
            box.Later(() => { box.Focus(); box.CaretIndex = box.Text.Length; }, DispatcherPriority.Input);
        });
        return at;
    }

    // ---------- its people ----------

    private void Waiting()
    {
        if (_link?.Requests is not { Count: > 0 } asks) { _waiting.Child = null; return; }
        async Task Answer((string Id, Who Who) a, bool yes)
        {
            var j = await Here.Api.Post($"{At}/requests/{a.Id.Enc()}/{(yes ? "accept" : "decline")}");
            _link = new GroupLink(j);
            if (yes) Say.Line(j.B("joined") ? $"{a.Who.Label} is in the group" : $"{a.Who.Label} is invited");
            Waiting();
            await C.LoadInfo();
        }
        _waiting.Child = Col(0, Section(asks.Count > 1 ? $"Waiting to join · {asks.Count}" : "Waiting to join"), Card([.. asks.Select(a => (UIElement)Col(9, Row(11, new Avatar(a.Who, 34), Col(0, Text(a.Who.Label, 14.5, null, FontWeights.Medium, false), Tiny(a.Who.Id)).Grow()),
            Row(8, Btn("Decline").Does(() => Answer(a, false)).Grow(), Btn("Accept", Kind.Accent).Does(() => Answer(a, true)).Grow())).Pad(13, 11))]));
    }

    private void People()
    {
        if (C.Info is not { } i) { _people.Child = null; _find.Show(false); return; }
        var (inside, guests) = (i.Sorted(_here.Keys), i.Guests());
        var many = inside.Count + guests.Count > Many;
        _find.Show(many);
        var want = many ? _find.Text.Trim() : "";
        bool Fits(Who w) => want.Length == 0 || $"{w.Name} {w.Id}".Contains(want, StringComparison.CurrentCultureIgnoreCase);
        var whole = _all || inside.Count <= First + 1 || want.Length > 0;
        List<UIElement?> rows =
        [
            want.Length == 0 && i.MayInvite() ? ListRow("Add people", null, null, Round(Icon("user-plus", 17, Skin.AccentStrong), Skin.AccentSoft, 10).Wide(34).Tall(34), Tiny(""), AddPeople) : null,
            .. (whole ? inside.Where(Fits) : inside.Take(First)).Select(w => Person(w, i)),
            .. (whole ? guests.Where(g => Fits(g.Who)) : guests.Take(3)).Select(g => Guest(g, i)),
            whole ? null : ListRow($"Show all {inside.Count + guests.Count}", null, null, null, Icon("caret-down", 14, Skin.Faint), () => { _all = true; People(); }),
        ];
        if (rows.All(r => r is null)) rows.Add(Small("Nobody by that name here.").Pad(14));
        _people.Swap(Col(0, Card([.. rows]), i.Named ? null : Small("To change who’s here, start a new group.").Pad(4, 8, 0, 0)));
    }

    private FrameworkElement Line(Who w, string under, Brush ink, UIElement? badge, ContextMenu? menu, double see = 1)
    {
        var name = Text(w.Label, 14.5, null, FontWeights.Medium, false);
        if (w.Me) name.Inlines.Add(new Run(" (you)") { Foreground = Skin.Soft, FontWeight = FontWeights.Normal });
        var dots = menu is null ? null : IconBtn("dots-three", $"More about {w.Label}", null, 30, Skin.Soft);
        if (dots is not null) dots.Click += (_, _) => menu!.Open(dots);
        var line = Row(11, new Avatar(w, 34) { Opacity = see, Dot = _here.ContainsKey(w.Id) ? Skin.Good : null }, Col(0, Ai.Beside(name, w), under.Length > 0 && under != w.Label ? Tiny(under, ink) : null).Grow().At(v: VerticalAlignment.Center), badge, dots).Pad(13, 7, menu is null ? 13 : 7, 7);
        line.Background = Skin.Clear;
        line.WithMenu(() => menu);
        return line;
    }

    private FrameworkElement Person(Who w, ChatInfo i)
    {
        var doing = _here.GetValueOrDefault(w.Id) ?? "";
        var turns = i.MayManage() && !w.Deleted && (!w.Owner || i.Owners() > 1);
        var menu = w.Me && !(turns && w.Owner) ? null : Menu(
            w.Me ? null : Item(w.IsSilicon ? "About this silicon" : "About this person", "user-circle", () => PersonCard.Open(w)),
            !turns ? null : w.Owner ? Item("No longer an owner", "crown", () => Do(() => Here.Api.Delete($"{At}/owners/{w.Id.Enc()}"), $"{w.Label} is no longer an owner")) : Item("Make an owner", "crown", () => Do(() => Here.Api.Put($"{At}/owners/{w.Id.Enc()}", J.Obj()), $"{w.Label} is an owner now")),
            w.Me || !i.MayTakeOut() ? null : Item("Take out of the group", "user-minus", () => Here.Do(() => Ask($"Take {w.Label} out?", $"{w.Label} won’t see this group any more. What they sent stays.", "Take out", () => Change(Here.Api.Delete($"{At}/members/{w.Id.Enc()}")))), true));
        return Line(w, doing.OrNull() ?? w.Id, doing.Length > 0 ? Skin.Good : Skin.Soft, w.Owner ? Badge("Owner", Skin.AccentStrong, Skin.AccentSoft) : null, menu);
    }

    private FrameworkElement Guest(GroupGuest g, ChatInfo i) => Line(g.Who, g.By is { } by ? $"Invited by {by}" : g.Who.Id, Skin.Soft, Badge("Invited", Skin.Warn, Skin.WarnSoft),
        i.MayInvite() || i.MayTakeOut() ? Menu(Item("Withdraw invitation", "x", () => Here.Do(() => Ask($"Withdraw {g.Who.Label}’s invitation?", "They can be asked again.", "Withdraw", () => Change(Here.Api.Delete($"{At}/members/{g.Who.Id.Enc()}")))), true)) : null, 0.7);

    private void AddPeople()
    {
        var (found, note, turn) = (Col(0), new Border(), 0);
        ISheet s = null!;
        async void Find(string q)
        {
            var mine = ++turn;
            q = q.Trim();
            if (q.Length > 0) await Task.Delay(200);
            if (mine != turn) return;
            List<Who> all;
            try { all = (await NewChat.Find(q)).Select(x => x.Who with { Id = x.Id }).ToList(); } catch (ApiError e) { all = []; Say.Line(e.Saying); }
            if (mine != turn) return;
            var known = (C.Info?.Members.Select(m => m.Id) ?? []).Concat(C.Info?.Guests().Select(g => g.Who.Id) ?? []).ToHashSet();
            found.Children.Clear();
            foreach (var w in all.Where(w => !known.Contains(w.Id)).Take(60))
                found.Children.Add(Tap(Row(11, new Avatar(w, 34), Col(0, Text(w.Label, 14.5, null, FontWeights.Medium, false), Tiny(w.Id)).Grow(), Icon("plus", 16, Skin.AccentStrong)).Pad(8, 6)).Called($"Add {w.Label}").Does(async () =>
                {
                    await Change(Here.Api.Post($"{At}/members", J.Obj(("id", w.Id))));
                    note.Child = Round(Small($"{w.Label} is invited. They join when they accept.", Skin.Good), Skin.GoodSoft, 9, new(11, 8, 11, 8));
                    Find(q);
                }));
            if (found.Children.Count == 0) found.Children.Add(Small(q.Length == 0 ? "Type a name or an id, such as c:ana." : "Nobody found.").Middle().Pad(0, 24));
        }
        var box = new Box { Hint = "Name or id" }.Changes(Find);
        s = Here.Shell.Sheet("Add people", Col(12, box, note, Scroll(found).Tall(260),
            C.Info?.More.May is null ? null : Card(Tap(ListRow("Copy group link", "Send it to anyone you want here", "link-simple"), null, 0).Does(CopyLink).Called("Copy group link")),
            Btn("Done", Kind.Second, null, () => s.Close())), 420);
        box.Later(() => box.Focus(), DispatcherPriority.Input);
        Find("");
    }

    // ---------- its link ----------

    private void Link()
    {
        if (_link is not { } link || C.Info?.MayInvite() != true) { _linkAt.Child = null; return; }
        if (link.Link is not { } l)
        {
            _linkAt.Child = Col(0, Section("Group link"), Card(ListRow("Invite with a link", "Whoever opens it can join this group.", "link-simple", null, Btn("Make a link").Does(() => Relink(Here.Api.Post($"{At}/link"))))));
            return;
        }
        var dots = IconBtn("dots-three", "More about the link", null, 32, Skin.Soft);
        dots.Click += (_, _) => Menu(
            Item("Make a new link", "arrows-clockwise", () => Here.Do(() => Ask("Make a new link?", "The old one stops working.", "Make a new link", () => Relink(Here.Api.Post($"{At}/link", J.Obj(("renew", true))), "New link made"), false))),
            Item("Turn off", "x", () => Here.Do(() => Relink(Here.Api.Delete($"{At}/link"), "The link is off")), true)).Open(dots);
        var shown = Text(l[(l.IndexOf("://", StringComparison.Ordinal) + 3)..], 12.5, null, null, false).With(t => { t.FontFamily = Skin.Mono; t.ToolTip = l; });
        _linkAt.Child = Col(0, Section("Group link"), Card(
            Row(7, Round(shown, Skin.Muted, 9, new(10, 0, 10, 0)).Tall(34).Grow(), Btn("Copy", Kind.Accent, "copy").Does(CopyLink), dots).Pad(11, 9, 7, 9),
            ListRow("Ask first", link.Ask ? "You let each person in." : "Whoever opens the link joins right away.", "hand-waving", null, Toggle(link.Ask, on => Here.Do(async () => { try { await Relink(Here.Api.Post($"{At}/link", J.Obj(("ask", on)))); } catch (ApiError) { Link(); throw; } }), "Ask first"))));
    }

    // ---------- what is in it, how it sounds, and going ----------

    private void Shared()
    {
        if (!Can.Shared && !Can.Pins) { _shared.Child = null; return; }
        System.Windows.Controls.Primitives.UniformGrid? strip = null;
        if (_recent.Count > 0)
        {
            strip = new() { Rows = 1, Columns = 4, Margin = new(-3, 0, -3, 8) };
            foreach (var a in _recent) strip.Children.Add(Tap(new Picture(a.Preview.OrNull() ?? a.Url, 9, false, 240).Tall(70), () => _v.Side("shared"), 9).With(b => b.Margin = new(3, 0, 3, 0)).Called(a.Name.OrNull() ?? "Picture"));
        }
        _shared.Child = Col(0, Section("Shared"), strip, Card(
            Can.Shared ? ListRow("Pictures and files", null, "images", click: () => _v.Side("shared")) : null,
            Can.Shared ? ListRow("Links", null, "link-simple", click: () => _v.Side("shared", "links")) : null,
            Can.Pins ? ListRow("Pinned messages", null, "push-pin", click: () => _v.Side("pins")) : null));
    }

    private void Rest()
    {
        if (C.Info is not { } i) { _rest.Child = null; return; }
        var (item, may) = (C.Item, i.More.May);
        var col = Col(0);
        if (item is not null)
        {
            col.Children.Add(Section("Notifications"));
            col.Children.Add(Card(ListRow("Mute", "No notifications and no sounds from it. Calls still ring.", item.Muted ? "bell-slash" : "bell", null, Toggle(item.Muted, on => _ = Here.Repo.Mute(item, on), "Mute"))));
        }
        if (!C.Interface.Now.IsEmpty)
        {
            col.Children.Add(Section("Look"));
            col.Children.Add(Card(ListRow("Clear what was added", "Buttons, panels and colours silicons made here, for everyone.", "eraser", null, Tiny(""), () => Here.Do(() =>
                Ask("Clear what was added?", "This chat goes back to its plain look, for everyone here. Silicons can add things again.", "Clear", async () => { await Here.Api.Delete($"{At}/custom"); await C.Interface.Load(); })))));
        }
        if (i.MayManage() && i.More.Rules is { } rules)
        {
            col.Children.Add(Section("Who may"));
            col.Children.Add(Card([.. GroupMore.Leaves.Select(r => (UIElement)ListRow(r.Words, null, null, null, Choice([("everyone", "Everyone"), ("owners", "Owners")], rules.GetValueOrDefault(r.Id) ?? "everyone",
                v => Here.Do(async () => { try { await Change(Here.Api.Patch(At, J.Obj(("permissions", J.Obj((r.Id, v)))))); } catch (ApiError) { Rest(); throw; } })).Called(r.Words)))]));
        }
        var ends = may?.End == true;
        if (item is not null || i.MayLeave() || ends) col.Children.Add(Card(
            item is null ? null : ListRow("Hide from Beetle", "It stays on Silicon DM, and comes back when you open it.", "eye-slash", null, Tiny(""), () =>
            {
                _ = Here.Repo.Hide(item, true);
                Here.Shell.LeaveChat(item.Key);
                Say.Line($"“{item.Title}” is hidden.", "Undo", () => _ = Here.Repo.Hide(item, false));
            }),
            i.MayLeave() ? ListRow("Leave group", null, "sign-out", null, Tiny(""), () => { if (may?.Heir == true) Heir(i); else Here.Do(() => Ask($"Leave {i.Title}?", "Someone in the group can invite you back.", "Leave", () => Leave(null))); }, true) : null,
            ends ? ListRow("Delete group", null, "trash", null, Tiny(""), () => Here.Do(() => Ask($"Delete {i.Title}?", "Everyone is taken out, and nobody can read it any more. This can’t be undone.", "Delete", () => Change(Here.Api.Delete(At)))), true) : null).Pad(0, 22, 0, 0));
        if (ReportSheet.Can && C.Cid is { } cid) col.Children.Add(Card(ListRow("Report", null, "flag", click: () => ReportSheet.Open(About.Group(cid))).Id("report")).Pad(0, 18, 0, 0));
        _rest.Swap(col);
    }

    /// <param name="next">Who owns it from then on, when they are its only owner.</param>
    private async Task Leave(string? next)
    {
        // A Beetle from before this takes a member out by their own id alone.
        if (C.Info?.More.May is null) { await Here.Api.Delete($"{At}/members/{Here.Repo.MyId!.Enc()}"); Here.Shell.LeaveChat(C.Key); await Here.Repo.LoadRail(); return; }
        await Change(Here.Api.Post($"{At}/leave", J.Obj(("owner", next))));
    }

    private void Heir(ChatInfo i)
    {
        var others = i.Heirs();
        var next = others.FirstOrDefault()?.Id;
        var list = Col(0);
        ISheet s = null!;
        void Show()
        {
            list.Children.Clear();
            foreach (var w in others) list.Children.Add(Tap(Row(11, new Avatar(w, 34), Col(0, Text(w.Label, 14.5, null, FontWeights.Medium, false), Tiny(w.Id)).Grow(), Icon(w.Id == next ? "check-circle" : "circle", 20, w.Id == next ? Skin.Accent : Skin.LineStrong, w.Id == next)).Pad(8, 6), () => { next = w.Id; Show(); }).Called(w.Label));
        }
        Show();
        s = Here.Shell.Sheet($"Leave {i.Title}?", Col(14, Text("You are its only owner. Choose who owns it next.", 14.5, Skin.Second), Scroll(list).With(x => x.MaxHeight = 300),
            Row(8, Btn("Cancel", Kind.Second, null, () => s.Close()), Btn("Leave", Kind.Danger).Does(async () => { if (next is null) return; await Leave(next); s.Close(); })).Right()), 400);
    }
}
