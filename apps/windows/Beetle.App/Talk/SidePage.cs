namespace Beetle.App.Talk;

/// <summary>Beside a chat: about it, what is pinned, what was shared, and a search in it.</summary>
public sealed class SidePage : Grid
{
    private readonly ChatView _v;
    private Core.Chat C => _v.Chat;

    public SidePage(ChatView v, string what, string query)
    {
        _v = v;
        var (title, body) = what switch
        {
            "pins" => ("Pinned", Found("pins", "", false, "push-pin", "Nothing is pinned", "Right-click a message to pin it for everyone here.")),
            "shared" => ("Shared", Shared()),
            "search" => ("Search", Search(query)),
            _ => ("About", About()),
        };
        Fill(this, [Col(0, Row(6, Title(title).Grow(), IconBtn("x", "Close (Esc)", () => v.Side(null), 32, Skin.Second)).Pad(18, 11, 10, 7), body.Grow())]);
    }

    // ---------- lists of messages ----------

    private FrameworkElement Found(string what, string query, bool files, string icon, string none, string? about = null, string? mark = null)
    {
        var list = Col(2).Pad(9, 2, 9, 14);
        var box = new Border { Child = new Dots { HorizontalAlignment = HorizontalAlignment.Center } };
        string? older = null;
        var more = Btn("More", Kind.Quiet).Middle();
        async Task Page(string? before)
        {
            try
            {
                var (items, next) = await C.Page(what, query, before);
                older = next;
                foreach (var e in items) foreach (var x in files ? e.Attachments.Count > 0 ? e.Attachments.Select(a => FileLine(e, a)) : [Line(e, mark)] : [Line(e, mark)]) list.Children.Add(x);
                more.Show(older is not null);
                box.Child = list.Children.Count == 0 ? Empty(icon, none, about) : Scroll(Col(4, list, more));
            }
            catch (ApiError e) { box.Child = Empty(e.NotThere ? "clock" : "cloud-slash", e.NotThere ? "Not here yet" : "Can’t be read now", e.NotThere ? "Your Beetle does not have this part yet." : e.Saying, Btn("Try again", Kind.Second, null, () => _ = Page(before))); }
        }
        more.Does(() => Page(older));
        _ = Page(null);
        return box;
    }

    private string From(Entry e) => e.Mine ? "You" : e.Role == "silicon" ? C.Title : e.From?.Label ?? "Someone";

    private FrameworkElement Line(Entry e, string? mark)
    {
        var words = new TextBlock { FontFamily = Skin.Font, FontSize = 14, Foreground = Skin.Second, TextWrapping = TextWrapping.Wrap, MaxHeight = 58, TextTrimming = TextTrimming.CharacterEllipsis };
        var text = Acts.Snippet(e, 220);
        if (mark is { Length: > 0 } && text.IndexOf(mark, StringComparison.CurrentCultureIgnoreCase) is >= 0 and var i)
        {
            words.Inlines.Add(new System.Windows.Documents.Run(text[..i]));
            words.Inlines.Add(new System.Windows.Documents.Run(text.Substring(i, mark.Length)) { Background = Skin.B(0xFFE58A), Foreground = Skin.Ink });
            words.Inlines.Add(new System.Windows.Documents.Run(text[(i + mark.Length)..]));
        }
        else Emoji.Into(words.Inlines, text, 14);
        return Tap(Col(2, Row(8, Text(From(e), 13.5, null, FontWeights.Medium, false).Grow(), Tiny(When.Short(e.At))), words).Pad(9, 7), () => Here.Do(() => _v.Thread.GoTo(e))).Called($"{From(e)}: {text}");
    }

    private FrameworkElement FileLine(Entry e, Attachment a)
    {
        if (a.Kind is "image" or "gif")
            return Tap(Row(10, new Picture(a.Preview.OrNull() ?? a.Url, 9, false, 200).Wide(46).Tall(46), Col(0, Text(a.Name.OrNull() ?? "Picture", 14, null, null, false), Tiny($"{From(e)} · {When.Short(e.At)}")).Grow().At(v: VerticalAlignment.Center)).Pad(7, 5), () => Here.Shell.View(a));
        if (a.Kind == "audio") return Col(3, Tiny($"{From(e)} · {When.Short(e.At)}"), new AudioLine(a, false)).Pad(7, 6);
        if (a.Kind == "video") return Col(3, Tiny($"{From(e)} · {When.Short(e.At)}"), Media.Of(a, false, 300)).Pad(7, 6);
        if (a.Kind == "link") return Tap(Row(10, Icon("link", 18, Skin.Second).Wide(30), Col(0, Text(a.Name.OrNull() ?? a.Link ?? a.Url, 14, null, null, false), Tiny($"{From(e)} · {When.Short(e.At)}")).Grow()).Pad(7, 6), () => Opening.Link(a.Link ?? a.Url)).WithWays(a);
        return Col(3, Media.FileCard(a, 300), Tiny($"{From(e)} · {When.Short(e.At)}").Pad(4, 0)).Pad(7, 6);
    }

    private FrameworkElement Shared()
    {
        var body = new Border();
        var bar = Row(2);
        (string Kind, string Words)[] kinds = [("all", "All"), ("files", "Files"), ("audio", "Audio"), ("links", "Links")];
        void Show(string kind)
        {
            bar.Children.Clear();
            foreach (var (k, w) in kinds) bar.Children.Add(Btn(w, Kind.Quiet, null, () => Show(k)).With(b => { b.MinHeight = 28; b.Padding = new(11, 0, 11, 0); if (k == kind) b.Background = b.Hover = Skin.White; }));
            body.Child = Found("shared", "kind=" + kind, true, "files", kind == "links" ? "No links yet" : kind == "audio" ? "No audio yet" : "Nothing shared yet");
        }
        Show("all");
        return Col(8, Round(bar, Skin.Muted, 11, new(3)).Left().Pad(16, 0), body.Grow());
    }

    private FrameworkElement Search(string query)
    {
        var body = new Border();
        var box = new Box { Hint = "Search this chat", Text = query };
        var turn = 0;
        async void Look(string q)
        {
            var mine = ++turn;
            q = q.Trim();
            if (q.Length < 2) { body.Child = Empty("magnifying-glass", "Find a message"); return; }
            await Task.Delay(260);
            if (mine == turn) body.Child = Found("search", "q=" + q.Enc(), false, "magnifying-glass", "No messages with that", null, q);
        }
        box.Changes(Look);
        box.Loaded += (_, _) => box.Focus();
        Look(query);
        return Col(8, box.Pad(16, 0), body.Grow());
    }

    // ---------- about ----------

    private FrameworkElement About()
    {
        var c = C;
        var col = Col(0).Pad(16, 6, 16, 24);
        void Show()
        {
            col.Children.Clear();
            var (info, spec, f) = (c.Info, c.Spec, Here.Repo.Features);
            var manage = c.Group && info?.CanManage == true;
            var words = c.Silicon ? spec?.Description : c.Group ? info?.Description : null;
            col.Children.Add(new Avatar(c.Who, 76).Middle());
            col.Children.Add(Heading(c.Title).With(t => t.TextAlignment = TextAlignment.Center).Pad(0, 10, 0, 0));
            if (!c.Group) col.Children.Add(new Selectable { Text = c.Who.Id, FontFamily = Skin.Font, FontSize = 13, Foreground = Skin.Soft, HorizontalAlignment = HorizontalAlignment.Center });
            if (!words.IsBlank()) col.Children.Add(Small(words, Skin.Second).With(t => t.TextAlignment = TextAlignment.Center).Pad(0, 6, 0, 0));
            col.Children.Add(Row(8, Btn("Call", Kind.Second, "phone", () => _v.Call()), manage ? Btn("Edit", Kind.Second, "pencil-simple", EditGroup) : null, c is { Silicon: true, Guest: false } ? Btn("Settings", Kind.Second, "gear-six", () => Here.Shell.Go("silicon/" + c.Handle)) : null).Middle().Pad(0, 14, 0, 0));
            col.Children.Add(Section("This chat"));
            col.Children.Add(Card(
                f.Pins ? ListRow("Pinned messages", null, "push-pin", click: () => _v.Side("pins")) : null, f.Shared ? ListRow("Files, links and audio", null, "files", click: () => _v.Side("shared")) : null,
                f.Search ? ListRow("Search", null, "magnifying-glass", click: () => _v.Side("search")) : null,
                c.Item is { } i ? ListRow("Notifications", null, "bell", null, Toggle(!i.Muted, on => _ = Here.Repo.Mute(i, !on), "Notifications")) : null));
            if (c.Group && info is not null)
            {
                col.Children.Add(Section($"{info.Members.Count} people"));
                col.Children.Add(Card([manage ? ListRow("Add people", null, "user-plus", click: AddPeople) : null, .. info.Members.Select(m => (UIElement)Member(m, manage))]));
                col.Children.Add(Card(ListRow("Leave group", null, "sign-out", click: Leave, danger: true)).Pad(0, 18, 0, 0));
            }
            else if (c.Item is { } item && !c.Silicon)
            {
                if (f.Contacts) { col.Children.Add(Section("Contact")); col.Children.Add(PersonCard.Contact(c.Who)); }
                col.Children.Add(Card(ListRow("Remove this chat", "From your list. The other person keeps theirs.", "trash", click: () => Here.Do(async () => { if (await Here.Shell.Confirm($"Remove {c.Title}?", "The chat leaves your list. It comes back when one of you writes.", "Remove", true) && await Here.Repo.Remove(item.Key)) Here.Shell.LeaveChat(item.Key); }), danger: true)).Pad(0, 18, 0, 0));
            }
        }
        void OnChat(Part p) { if (p.HasFlag(Part.Header)) Show(); }
        col.Loaded += (_, _) => { c.Changed -= OnChat; c.Changed += OnChat; Show(); };
        col.Unloaded += (_, _) => c.Changed -= OnChat;
        _ = c.LoadInfo();
        return Scroll(col);
    }

    private FrameworkElement Member(Who m, bool manage)
    {
        var me = m.Me || m.Id == Here.Repo.MyId;
        var tag = m.Owner ? Badge("Made it") : m.Pending ? Badge("Asked") : null;
        var out_ = manage && !me && !m.Owner ? IconBtn("x", $"Take {m.Label} out", null, 28, Skin.Soft).Does(async () =>
        {
            if (!await Here.Shell.Confirm($"Take {m.Label} out?", "They stop getting this group’s messages.", "Take out", true)) return;
            await Here.Api.Delete($"/api/chats/{C.Cid!.Enc()}/members/{m.Id.Enc()}");
            await C.LoadInfo();
        }) : null;
        return ListRow(m.Label + (me ? " (you)" : ""), m.Id, null, new Avatar(m, 32), Row(6, tag, out_), null);
    }

    private void AddPeople()
    {
        var picked = new List<string>();
        ISheet s = null!;
        var go = Btn("Add", Kind.Primary);
        go.IsEnabled = false;
        go.Does(async () => { await Here.Api.Post($"/api/chats/{C.Cid!.Enc()}/members", J.Obj(("members", J.Texts(picked)))); s.Close(); await C.LoadInfo(); });
        s = Here.Shell.Sheet("Add people", Col(12, Pickers.People(Views.NewChat.Find, [.. (C.Info?.Members ?? []).Select(m => m.Id)], p => { picked = [.. p.Select(x => x.Id)]; go.IsEnabled = picked.Count > 0; }), go));
    }

    private void EditGroup()
    {
        var info = C.Info!;
        var name = new Box { Text = info.Named ? info.Title : "", Hint = "Group name" };
        var about = new Box { Text = info.Description, Hint = "What it is about", AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, MinHeight = 80, VerticalContentAlignment = VerticalAlignment.Top };
        ISheet s = null!;
        s = Here.Shell.Sheet("Edit group", Col(12, Col(5, Small("Name"), name), Col(5, Small("About"), about), Btn("Save", Kind.Primary).Does(async () =>
        {
            await Here.Api.Patch($"/api/chats/{C.Cid!.Enc()}", J.Obj(("title", name.Text.Trim()), ("description", about.Text.Trim())));
            s.Close();
            await C.LoadInfo();
            await Here.Repo.LoadRail();
        })));
    }

    private async void Leave()
    {
        if (!await Here.Shell.Confirm($"Leave {C.Title}?", "You stop getting its messages. Someone in it can add you again.", "Leave", true)) return;
        Here.Do(async () => { await Here.Api.Delete($"/api/chats/{C.Cid!.Enc()}/members/{Here.Repo.MyId!.Enc()}"); Here.Shell.LeaveChat(C.Key); await Here.Repo.LoadRail(); });
    }
}

/// <summary>Who someone is: a chat with them, and whether they are a contact.</summary>
public static class PersonCard
{
    public static void Open(Who who)
    {
        ISheet s = null!;
        var at = new Border();
        void Draw(Who w) => at.Child = Col(12, new Avatar(w, 84).Middle(), Heading(w.Label).With(t => t.TextAlignment = TextAlignment.Center),
            new Selectable { Text = w.Id, FontFamily = Skin.Font, FontSize = 13, Foreground = Skin.Soft, HorizontalAlignment = HorizontalAlignment.Center },
            Btn("Message", Kind.Primary, "chat-circle").Does(async () => { var key = await Here.Repo.StartChat([w.Id], null); s.Close(); Here.Shell.OpenChat(key); }).Middle(),
            Here.Repo.Features.Contacts && Here.Repo.Items.All(i => i.AccountId != w.Id || i.Role != "custodian") ? Contact(w) : null);
        Draw(who);
        s = Here.Shell.Sheet(who.IsSilicon ? "Silicon" : "Person", at, 380);
        if (who.Name == who.Id || who.Name.Length == 0) Here.Do(async () => { var r = await Here.Api.Get($"/api/people/lookup?id={who.Id.Enc()}"); if (r["account"].IsObject) Draw(new Who(r["account"])); });
    }

    /// <summary>Adds someone, or changes what they are called; shown at once, and put back with a word why when it did not go.</summary>
    public static FrameworkElement Contact(Who who)
    {
        var at = new Border { MinHeight = 44 };
        void Draw(Who? saved)
        {
            if (saved is null) { at.Child = Btn("Add to contacts", Kind.Second, "user-plus").Does(async () => { Draw(await Here.Repo.SaveContact(who.Id, who.Label)); }).Middle(); return; }
            var name = new Box { Text = saved.Label, MaxLength = 120 }.Called("Name in your contacts");
            async void Keep()
            {
                var to = name.Text.Trim();
                if (to.Length == 0 || to == saved!.Label) { name.Text = saved!.Label; return; }
                var was = saved;
                saved = saved with { Name = to };
                try { await Here.Repo.SaveContact(who.Id, to); } catch (ApiError e) { saved = was; name.Text = was.Label; Say.Line(e.Saying); }
            }
            name.LostKeyboardFocus += (_, _) => Keep();
            name.KeyDown += (_, e) => { if (e.Key == Key.Enter) { e.Handled = true; Keep(); } };
            at.Child = Row(8, name.Grow(), Btn("Remove", Kind.Quiet).Does(async () => { await Here.Repo.ForgetContact(who.Id); Draw(null); }));
        }
        at.Child = new Dots { HorizontalAlignment = HorizontalAlignment.Center };
        Here.Do(async () => { try { var all = await Here.Repo.Contacts(); Draw(all.FirstOrDefault(c => c.Id == who.Id || c.Uuid is not null && c.Uuid == who.Uuid)); } catch (ApiError) { at.Child = null; } });
        return at;
    }

    /// <summary>After someone is let in: one press saves them.</summary>
    public static void Offer(Who w) => Say.Line($"Add {w.Label} to your contacts?", "Add", () => Here.Do(async () => { var c = await Here.Repo.SaveContact(w.Id, w.Label); Say.Line($"{c.Label} is in your contacts."); }));
}
