using Beetle.App.Talk;

namespace Beetle.App.Views;

/// <summary>A silicon's settings: who it is, its apps and who may talk to it; the rest under Advanced.</summary>
public sealed class SiliconPage : Page_
{
    private readonly SiliconSettings _m;
    private readonly Border _bar = new(), _tabs = new(), _in = new();
    private readonly string _handle;
    private string _tab;
    private string _drawn = "";

    private static readonly (string Id, string Words, bool Deep)[] Tabs = [("general", "General", false), ("apps", "Apps", false), ("share", "Share", false), ("info", "Info", false), ("models", "Models", true), ("prompts", "Prompts", true), ("logs", "Logs", true)];

    public SiliconPage(string handle, string? tab) : base(Here.Repo.Silicon(handle)?.Name ?? "Settings", 720, () => Here.Shell.OpenChat("s:" + handle))
    {
        _handle = handle;
        _tab = tab ?? "general";
        _m = new SiliconSettings(Here.Hub, handle);
        Body.Child = Col(0, _bar, _tabs, _in);
        void Status(string h) { if (h == handle) _ = _m.Load(); }
        void Does(string h) { if (h == handle && _tab == "general") _how?.Invoke(); }
        var repo = Here.Repo;
        While(() => { _m.Changed += Draw; _m.Said += Say.Line_; repo.SiliconChanged += Status; repo.DoingChanged += Does; }, () => { repo.DoingChanged -= Does; _m.Changed -= Draw; _m.Said -= Say.Line_; repo.SiliconChanged -= Status; });
        _in.Child = new Dots { HorizontalAlignment = HorizontalAlignment.Center, Margin = new(0, 50, 0, 0) };
        _ = _m.Load();
    }

    private void Draw()
    {
        if (_m.Spec is not { } s || s.Raw["apps"].IsNull && _m.Problem is null && s.Raw["isis"].IsNull)
        {
            if (_m.Problem is { } bad) _in.Child = Empty("cloud-slash", "Can’t read its settings", bad, Btn("Try again", Kind.Second, null, () => _ = _m.Load()));
            if (_m.Spec is null) return;
            s = _m.Spec;
        }
        Named = s.Name;
        _bar.Child = _m.Issues.Count > 0 ? Col(8, Note("It wasn’t restarted: its files didn’t pass the check, so it keeps running as it was.", true), Rich.Code(string.Join('\n', _m.Issues))).Pad(0, 0, 0, 14)
            : s.Pending ? Round(Row(10, Icon("info", 18, Skin.AccentStrong), Text("Saved. Your changes apply when it restarts.", 14).Grow(), Btn("Apply now", Kind.Accent).Does(_m.Apply).With(b => b.Busy = _m.Busy).Id("apply")), Skin.AccentSoft, 13, new(13, 8, 8, 8)).Pad(0, 0, 0, 14) : null;
        Bar();
        // A page someone types in is not drawn again under their hands.
        var sign = $"{_tab}|{(_tab is "general" ? s.State + s.Raw["pfp"] + s.Raw["seed"] + s.Name : _tab is "apps" ? "" : _tab is "share" ? _m.Share.ToString() : _tab is "models" ? s.Raw["isis"].ToString() : _tab is "prompts" ? _m.Prompts?.ToString() : _tab is "info" ? s.State : "")}";
        if (sign == _drawn && _in.Child is not Dots) return;
        if (_in.IsKeyboardFocusWithin && Keyboard.FocusedElement is TextBox && sign.Split('|')[0] == _drawn.Split('|')[0] && _tab != "prompts") return;
        _drawn = sign;
        Show();
    }

    private void Go(string tab) { _tab = tab; _drawn = ""; Draw(); }

    private bool _deep;
    private void Bar()
    {
        _deep |= Tabs.First(t => t.Id == _tab).Deep;
        var row = Row(2);
        foreach (var (id, words, deep) in Tabs.Where(t => !t.Deep || _deep))
            row.Children.Add(Btn(words, Kind.Quiet, null, () => Go(id)).With(b => { b.MinHeight = 30; b.Padding = new(11, 0, 11, 0); if (id == _tab) b.Background = b.Hover = Skin.White; }).Id("tab-" + id));
        if (!_deep) row.Children.Add(Btn("Advanced", Kind.Quiet, null, () => { _deep = true; Go("models"); }).With(b => { b.MinHeight = 30; b.Padding = new(11, 0, 11, 0); }).Id("tab-advanced"));
        _tabs.Child = Round(row, Skin.Muted, 12, new(3)).Left().Pad(0, 0, 0, 18);
    }

    private void Show()
    {
        var s = _m.Spec!;
        _in.Child = _tab switch { "apps" => Apps(s), "share" => Share(s), "info" => Info(s), "models" => Models(s), "prompts" => Prompts(), "logs" => new LogsView(_m) { Height = 560 }, _ => General(s) };
    }

    // ---------- general ----------

    /// <summary>What it is at now, drawn alone: the page isn't, for that.</summary>
    private Action? _how;

    private FrameworkElement General(SiliconSpec s)
    {
        var name = new Box { Text = s.Name, MaxLength = 60 }.Done(v => { if (v.Trim().Length > 0) _ = _m.Rename(v); }, true);
        var about = new Box { Text = s.Description, Hint = "What is it for?", MaxLength = 400, AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, MinHeight = 84, VerticalContentAlignment = VerticalAlignment.Top }.Done(v => _ = _m.Describe(v), true);
        var on = s.State is "running" or "starting";
        var paused = s.State == "paused";
        var state = ChatView.StateOf(s.State) ?? ("Stopped", Skin.Faint);
        var (dot, words) = (Round(null, state.Item2, 5).Wide(9).Tall(9).At(v: VerticalAlignment.Center), Text(state.Item1, 14.5, null, FontWeights.Medium).Id("how"));
        _how = () => { var doing = Here.Repo.DoingOf(_handle, s.State); (dot.Background, words.Text) = (doing is null ? state.Item2 : Skin.Accent, doing?.Say ?? state.Item1); };
        _how();
        Press Act(string words, string icon, string what) => Btn(words, Kind.Second, icon).Does(() => _m.Act(what));
        return Col(0,
            Row(22, Col(8, new Avatar(s.Who, 96).Middle(), Btn("Change", Kind.Quiet).With(b => b.Click += (_, _) => Menu(
                    Item("Choose a photo", "camera", () => { if (Photos.Choose() is { } p) _ = _m.Photo(p.Data, p.Mime, "photo.jpg"); }), Item("Another face", "shuffle", () => _ = _m.Creature(Creature.NewSeed())),
                    s.Who.Photo is not null ? Item("Use its pixel face", "user-square", () => _ = _m.NoPhoto()) : null).Open(b))).Top(),
                Col(14, Col(5, Small("Name"), name), Col(5, Small("About"), about)).Grow()),
            Section("How it is"),
            Card(Row(10, dot, Col(0, words, s.Raw["status"].Said("lastError") is { } bad && s.State != "running" ? Small(bad, Skin.Warn) : null).Grow(),
                on ? Act("Restart", "arrow-clockwise", "restart") : null, on ? Act("Pause", "pause", "pause") : paused ? Act("Go on", "play", "resume") : Act("Start", "play", "start"), on || paused ? Act("Stop", "stop", "stop") : null).Pad(14, 10, 10, 10)),
            Section("Removing it"),
            Card(ListRow($"Remove {s.Name}", "It’s stopped and taken out of your Home.", "trash", click: Remove, danger: true)));
    }

    private void Remove()
    {
        var s = _m.Spec!;
        var typed = new Box { Hint = s.Id };
        var account = false;
        ISheet sheet = null!;
        var go = Btn("Remove", Kind.Danger);
        go.IsEnabled = false;
        typed.Changes(v => go.IsEnabled = v.Trim() == s.Id);
        go.Does(async () => { await _m.Delete(account); sheet.Close(); await Here.Repo.LoadRail(); Here.Shell.Go(""); Say.Line($"{s.Name} is gone."); });
        sheet = Here.Shell.Sheet($"Remove {s.Name}?", Col(14, Text("It’s stopped and taken out of your Home. Its conversations in Beetle go with it.", 14.5, Skin.Second),
            Here.Repo.Me?.Dev == true ? null : ListRow($"Also delete the account {s.Id}", "Gone for good. Nobody can use this id again for a while.", null, null, Toggle(false, on => account = on, "Also delete its account")),
            Col(5, Small($"Type {s.Id} to be sure"), typed), Row(8, Btn("Cancel", Kind.Second, null, () => sheet.Close()), go).Right()), 440);
    }

    // ---------- apps ----------

    private FrameworkElement Apps(SiliconSpec s)
    {
        var list = new Border { Child = new Dots { Margin = new(14) } };
        var find = new Box { Hint = "Search apps" };
        var turn = 0;
        async void Look()
        {
            var mine = ++turn;
            await Task.Delay(find.Text.Length > 0 ? 220 : 0);
            if (mine != turn) return;
            try
            {
                var r = await _m.Catalog(find.Text.Trim());
                if (mine != turn) return;
                var have = _m.Spec!.Raw.Strings("apps");
                var items = r["items"].Items.OrderByDescending(a => have.Contains(a.S("id"))).ToList();
                FrameworkElement Line(J a)
                {
                    var id = a.S("id");
                    Switch t = null!;
                    t = Toggle(a.B("core") || have.Contains(id), async on => { var now = _m.Spec!.Raw.Strings("apps").Where(x => x != id); if (!await _m.SetApps(on ? now.Append(id) : now)) t.IsChecked = !on; }, a.Said("name") ?? id);
                    t.IsEnabled = !a.B("core");
                    return ListRow(a.Said("name") ?? Creating.AppName(id), a.B("core") ? a.Said("why") ?? a.Said("tagline") : a.Said("tagline"), null, AppMark(a), t);
                }
                var (own, core) = (items.Where(a => !a.B("core")).ToList(), items.Where(a => a.B("core")).ToList());
                list.Child = Col(0, r["store_ok"].Flag == false ? Note("The app store can’t be reached right now. These are the apps it already has.") : null, own.Count == 0 ? Small("No app like that.").Pad(6) : Card([.. own.Select(Line)]), core.Count == 0 ? null : Section("Always on"), core.Count == 0 ? null : Card([.. core.Select(Line)]));
            }
            catch (ApiError e) { if (mine == turn) list.Child = Small(e.Saying).Pad(6); }
        }
        find.Changes(_ => Look());
        Look();
        return Col(12, find, list);
    }

    private static FrameworkElement AppMark(J a)
    {
        var name = (a.Said("name") ?? a.S("id")).Replace("Silicon ", "");
        var tile = Round(Text(name[..Math.Min(2, name.Length)], 12, Skin.Second, FontWeights.SemiBold, false).Middle(), Skin.Muted, 8).Wide(32).Tall(32);
        if (a.Said("icon") is { } url && url.StartsWith("https://", StringComparison.Ordinal)) { var p = new Picture(url, 8, false, 96); p.Settled += () => { if (!p.Missing) tile.Child = p; }; tile.Child = p; }
        return tile;
    }

    // ---------- share ----------

    private bool _askedShare;
    private FrameworkElement Share(SiliconSpec s)
    {
        if (!_askedShare) { _askedShare = true; _ = _m.LoadShare(); }
        if (_m.Share.IsNull) return new Dots { Margin = new(14) };
        var to = new Box { Hint = "c:name or an email" };
        var send = Btn("Share", Kind.Primary);
        send.Does(async () => { if (to.Text.IsBlank()) return; if (await _m.ShareWith(to.Text)) { to.Text = ""; Say.Line("Shared."); } });
        to.Done(_ => send.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)));
        var link = _m.Share["link"].Text ?? _m.Share["link"].Said("url");
        var guests = _m.Share["guests"].Items;
        var asked = _m.Share["invites"].Items;
        return Col(0, Text($"Whoever you share {s.Name} with gets a chat of their own with it. They can’t change its settings.", 14.5, Skin.Second).Pad(0, 0, 0, 14),
            Row(8, to.Grow(), send), Section("A link anyone can use"),
            Card(link is null ? ListRow("Make a link", "Whoever has it can chat with this silicon.", "link", click: () => _ = _m.ShareLink())
                : Row(8, new Selectable { Text = link, FontFamily = Skin.Font, FontSize = 13.5, Foreground = Skin.Second, TextWrapping = TextWrapping.Wrap }.Grow(), Btn("Copy", Kind.Second, "copy", () => { if (Pasteboard.Put(link)) Say.Line("Copied."); }), Btn("New link", Kind.Quiet, null, () => Here.Do(async () => { if (await Here.Shell.Confirm("Make a new link?", "The old one stops working.", "Make a new link")) await _m.ShareLink(true); }))).Pad(14, 9, 9, 9)),
            guests.Count + asked.Count == 0 ? null : Section("Shared with"),
            guests.Count + asked.Count == 0 ? null : Card([
                .. guests.Select(g => (UIElement)ListRow(g.Said("name") ?? g.S("id"), g.S("id"), null, new Avatar(new Who(g), 32), IconBtn("x", "Stop sharing", () => Here.Do(async () => { if (await Here.Shell.Confirm($"Stop sharing with {g.Said("name") ?? g.S("id")}?", "Their chat with it closes.", "Stop sharing", true)) await _m.Unshare(g.S("id"), false); }), 28, Skin.Soft))),
                .. asked.Select(i => (UIElement)ListRow(i.S("to"), "Asked, not in yet", "envelope-simple", null, IconBtn("x", "Take it back", () => _ = _m.Unshare(i.S("id"), true), 28, Skin.Soft)))]));
    }

    // ---------- info ----------

    private FrameworkElement Info(SiliconSpec s)
    {
        var r = s.Raw;
        FrameworkElement Fact(string k, string? v) => v.IsBlank() ? new Border() : Row(12, Small(k).Wide(130).Top(), new Selectable { Text = v!, FontFamily = Skin.Font, FontSize = 14, Foreground = Skin.Ink, TextWrapping = TextWrapping.Wrap }.Grow()).Pad(14, 8);
        var file = new Border();
        var files = new Border { Child = new Dots() };
        Here.Do(async () =>
        {
            var all = await _m.Files();
            async void Read(string? path) { file.Child = new Dots(); try { file.Child = Rich.Code(await _m.FileText(path)); } catch (ApiError e) { file.Child = Small(e.Saying); } }
            files.Child = all.Count == 0 ? Small("No files.") : Choice([.. all.Select(f => (f, f))], null, Read, "Choose a file").Left();
        });
        return Col(0, Card(Fact("Id", s.Id), Fact("Looked after by", s.Owner), Fact("Its minds", string.Join(", ", r["isis"].Items.Select(i => i.S("name")))), Fact("Apps", string.Join(", ", r.Strings("apps").Select(Creating.AppName))), Fact("Created", When.Exact(r.Said("createdAt"))),
                Fact("Last restarted", When.Exact(r.Said("deployedAt"))), Fact("How it is", ChatView.StateOf(s.State)?.Words), r["status"].Said("streamUrl") is { } url ? ListRow("Watch it work", "Everything it does, only for you", "broadcast", click: () => Web.Open(url)) : null,
                r["status"].Said("activityUrl") is { } open ? ListRow("See when it’s at work", "For everyone: only that it reads a file or uses git, never which or for whom", "users", click: () => Web.Open(open)).Id("activity") : null),
            Section("Its files"), Col(10, files, file));
    }

    // ---------- models ----------

    private J _models = J.Null, _now = J.Null;
    private FrameworkElement Models(SiliconSpec s)
    {
        if (_models.IsNull)
        {
            Here.Do(async () => { _models = await _m.Models(); _drawn = ""; Draw(); try { _now = await _m.ModelsNow(); } catch (ApiError) { } _drawn = ""; Draw(); });
            return new Dots { Margin = new(14) };
        }
        return Col(14, [Small("Each mind can think with another model. A kind of work lets your Home pick the best one it has."), .. s.Raw["isis"].Items.Select(i =>
        {
            var name = i.S("name");
            var set = i.S("model");
            var usual = i.Said("baseModel") ?? _models["categories"].Items.FirstOrDefault(c => c.S("id") == set)?.S("id") ?? "";
            var next = _now["minds"][name]["next"];
            var runs = next.IsArray ? next.Items.FirstOrDefault(x => x.B("healthy")) ?? next[0] : next;
            var note = runs.Said("label") is { } l ? $"Its next answer runs on {l}{(runs.Said("accountName") is { } a ? " · " + a : "")}." : null;
            return (UIElement)ModelPick.Card(name, _models, set, usual, i["modelOptions"], note, set.Length == 0 || set == usual ? null : () => _ = _m.SetModel(name, ""),
                // A kind of work is this silicon's own choice; a model can be for all that follow the Home.
                v => { if (_models["models"].Items.Any(m => m.S("address") == v)) For(s, usual, v, J.Obj(), () => _m.SetModel(name, v)); else _ = _m.SetModel(name, v); },
                o => For(s, usual, null, o, () => _m.SetOptions(name, o)));
        })]);
    }

    /// <summary>Asks whom a change is for: this silicon alone, or every one that lets the Home pick.</summary>
    private void For(SiliconSpec s, string kind, string? model, J options, Func<Task> one) => Here.Do(async () =>
    {
        var home = new HomeModel(Here.Hub);
        if (kind.Length == 0 || await home.Reaches(kind, s.Handle) is not { } reach || reach.Follow.All(w => w.Id == s.Id)) { await one(); return; }
        var words = model is null ? "this" : ModelPick.Name(_models["models"].Items.First(m => m.S("address") == model));
        ISheet sheet = null!;
        FrameworkElement Faces(IEnumerable<Who> all) { var w = new WrapPanel(); foreach (var x in all) w.Children.Add(Row(6, new Avatar(x, 20), Small(x.Name, Skin.Second)).Pad(0, 0, 12, 6)); return w; }
        var closed = false;
        sheet = Here.Shell.Sheet(model is null ? "Change this for…" : $"Use {words} for…", Col(12,
            Card(ListRow($"Only {s.Name}", "The others stay as they are.", null, new Avatar(s.Who, 32), click: () => { sheet.Close(); Here.Do(one); }),
                ListRow("Every silicon that follows your Home", $"Changes your Home’s list for “{ModelPick.Kinds.GetValueOrDefault(kind) ?? kind}”. New silicons get it too.", "house", click: () =>
                {
                    sheet.Close();
                    Here.Do(async () => { var undo = await home.ForAll(reach, model, options); _models = J.Null; _drawn = ""; Draw(); Say.Line($"Your Home uses {words} for this now, from each silicon’s next message.", "Undo", () => Here.Do(async () => { await undo(); _models = J.Null; _drawn = ""; Draw(); Say.Line("Your Home is as it was."); })); });
                })),
            Small("Follow it"), Faces(reach.Follow), reach.Own.Count == 0 ? null : Small("Keep a choice of their own"), reach.Own.Count == 0 ? null : Faces(reach.Own)), 460, () => { if (!closed) { closed = true; _drawn = ""; Draw(); } });
    });

    // ---------- prompts and DNA ----------

    private bool _askedPrompts;
    private MindsEditor? _editor;
    private FrameworkElement Prompts()
    {
        if (!_askedPrompts) { _askedPrompts = true; Here.Do(async () => { await _m.LoadPrompts(); _drawn = ""; Draw(); }); return new Dots { Margin = new(14) }; }
        if (_m.Prompts is null) return Empty("file-text", "Not here yet", "Your Beetle does not have this part yet.");
        _editor ??= new MindsEditor(_m, _m.Spec!.Name);
        _editor.Draw();
        if (_editor.Parent is Border was) was.Child = null;
        return _editor;
    }
}

/// <summary>What a silicon's runner logged: the newest at the foot, more as one reads up, and a filter over all of it.</summary>
public sealed class LogsView : Grid
{
    private readonly SiliconSettings _m;
    private readonly TextBox _text = new() { IsReadOnly = true, FontFamily = Skin.Mono, FontSize = 12, Foreground = Skin.Second, Background = Skin.White, BorderThickness = new(0), VerticalScrollBarVisibility = ScrollBarVisibility.Auto, TextWrapping = TextWrapping.Wrap, Padding = new(12) };
    private readonly Press _older;
    private string? _before;
    private string _q = "", _last = "";
    private int _turn;

    public LogsView(SiliconSettings m)
    {
        _m = m;
        _older = Btn("Earlier", Kind.Quiet, "arrow-up").Does(Older);
        var find = new Box { Hint = "Filter" };
        find.Changes(async q => { var mine = ++_turn; await Task.Delay(250); if (mine != _turn) return; _q = q.Trim(); await Fresh(); });
        Children.Add(Col(10, Row(8, find.Grow(), _older, Btn("Save all", Kind.Second, "download-simple").Does(Save)), Round(_text, Skin.White, 14, new(2), Skin.Line).Grow()));
        Talk.Media.Every(TimeSpan.FromSeconds(4), this, () => _ = Follow());
        _ = Fresh();
    }

    private static string Lines(IEnumerable<J> items) => string.Concat(items.Select(x => $"{When.Parse(x.S("at"))?.ToLocalTime():dd MMM HH:mm:ss}  {(x.S("level") is "error" or "warn" ? x.S("level").ToUpperInvariant() + "  " : "")}{x.S("line")}\n"));
    private Task<J> Read(string? before) => _m.Logs($"?limit=300{(before is null ? "" : "&before=" + before.Enc())}{(_q.Length > 0 ? "&q=" + _q.Enc() : "")}");

    private async Task Fresh()
    {
        try { var r = await Read(null); var items = r["items"].Items; _text.Text = items.Count == 0 ? (_q.Length > 0 ? "Nothing with that." : "Nothing logged yet.") : Lines(items); _last = items.LastOrDefault()?.S("p") ?? ""; _before = r.Said("older"); _older.IsEnabled = _before is not null; _text.ScrollToEnd(); }
        catch (ApiError e) { _text.Text = e.Saying; }
    }

    private async Task Older()
    {
        if (_before is null) return;
        var r = await Read(_before);
        var height = _text.ExtentHeight;
        _text.Text = Lines(r["items"].Items) + _text.Text;
        _before = r.Said("older");
        _older.IsEnabled = _before is not null;
        _text.UpdateLayout();
        _text.ScrollToVerticalOffset(_text.ExtentHeight - height);
    }

    private async Task Follow()
    {
        if (_text.ExtentHeight - _text.VerticalOffset - _text.ViewportHeight > 60 || _text.SelectionLength > 0) return;
        try
        {
            var items = (await Read(null))["items"].Items;
            var at = items.ToList().FindIndex(x => x.S("p") == _last);
            if (items.Count == 0 || at == items.Count - 1) return;
            if (at < 0) { await Fresh(); return; }
            _text.AppendText(Lines(items.Skip(at + 1)));
            _last = items[^1].S("p");
            _text.ScrollToEnd();
        }
        catch (ApiError) { }
    }

    private async Task Save()
    {
        var d = new Microsoft.Win32.SaveFileDialog { FileName = $"{_m.Handle}-logs.txt", Filter = "Text|*.txt" };
        if (d.ShowDialog(Here.Shell) != true) return;
        await using (var f = File.Create(d.FileName)) await Here.Api.Download($"/api/silicons/{_m.Handle.Enc()}/logs/download", f);
        Say.Line("Saved.", "Show it", () => Talk.ChatFiles.Reveal(d.FileName));
    }
}
