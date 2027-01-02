namespace Beetle.App.Talk;

/// <summary>One chat: who it is with, its messages, where to write, and what a silicon added to it.</summary>
public sealed partial class ChatView : Grid, IThread
{
    public Core.Chat Chat { get; }
    public Thread_ Thread { get; }
    public Composer Composer { get; }
    private readonly Border _head = new(), _going = new(), _pinned = new(), _banners = new(), _foot = new(), _side = new(), _custom = new(), _drop, _middle = new();
    private readonly HashSet<string> _picks = [];
    private string? _open;
    private int _wide;

    public double Wide => Thread.Wide;
    public bool Selecting { get; private set; }

    public ChatView(Core.Chat chat)
    {
        Chat = chat;
        _sideIs = new(Here.Hub.Prefs, chat.Key);
        Background = Skin.White;
        AllowDrop = true;
        Thread = new Thread_(this);
        Composer = new Composer(this);
        _drop = Round(Col(8, Icon("paperclip", 30, Skin.Accent), Text("Drop to attach", 17, Skin.Accent, FontWeights.SemiBold)).At(HorizontalAlignment.Center, VerticalAlignment.Center), Skin.B(0xF4F7FF, 0.95), 20, null, Skin.Accent).With(b => { b.Margin = new(14); b.IsHitTestVisible = false; b.Visibility = Visibility.Collapsed; });
        var talk = Col(0, _head, new AskedCards(chat), _going, _pinned, _banners, _middle.Grow(), _foot);
        ColumnDefinitions.Add(new());
        ColumnDefinitions.Add(new() { Width = GridLength.Auto });
        ColumnDefinitions.Add(new() { Width = GridLength.Auto });
        SetColumn(_custom, 1);
        SetColumn(_sideEdge, 1);
        SetColumn(_side, 2);
        Fill(this, [talk, _custom, Edge(), _side, _drop]);
        _middle.Child = Thread;
        Head();
        Foot();
        Custom();
        Going();
        Here.Calls.Changed += Going;
        chat.Changed += OnChat;
        chat.Arrived += Came;
        chat.Ran += Ran;
        chat.Interface.Said += Say.Line_;
        _repo.DoingChanged += Does;
        _repo.HomeChanged += Knows;
        _blocks.Changed += Blocks_;
        DragEnter += Over;
        DragOver += Over;
        DragLeave += (_, _) => _drop.Show(false);
        Drop += (_, e) => { _drop.Show(false); if (e.Data.GetData(DataFormats.FileDrop) is string[] f) { Composer.Attach(f); e.Handled = true; } else if (e.Data.GetData(DataFormats.UnicodeText) is string t) { chat.InsertText(t); e.Handled = true; } };
        SizeChanged += (_, e) => { var w = e.NewSize.Width < 760 ? 1 : 2; if (w != _wide) { _wide = w; Head(); Custom(); } else Sides(); };
        Thread.Refresh();
    }

    // ---------- what is pinned ----------

    private readonly Repo _repo = Here.Repo;
    private readonly Blocks _blocks = Here.Hub.Trust.Blocks;
    private List<Entry> _pins = [];
    private string _pinsAre = "";
    private int _pinAt;
    private bool _pinsRead;

    /// <summary>One line under the header while something is pinned: a press goes to that message, and the next press to the next.</summary>
    private async void Pins(bool again = false)
    {
        if (!Here.Repo.Features.Pins) { _pinned.Child = null; return; }
        var here = string.Join(',', Chat.Entries.Where(e => e.Pinned is not null).Select(e => e.Id));
        if (_pinsRead && here == _pinsAre && !again) return;
        _pinsRead = true;
        _pinsAre = here;
        try { _pins = (await Chat.Page("pins")).Items; } catch (ApiError) { return; }
        _pinAt = 0;
        PinBar();
    }

    private void PinBar()
    {
        if (_pins.Count == 0) { _pinned.Child = null; return; }
        var e = _pins[_pinAt %= _pins.Count];
        var line = Tap(Row(10, Icon("push-pin", 15, Skin.Accent), Text(_pins.Count == 1 ? "Pinned" : $"Pinned · {_pinAt + 1} of {_pins.Count}", 13, Skin.Accent, FontWeights.Medium, false), Emoji.Line(Acts.Snippet(e, 160).ReplaceLineEndings(" "), 13, Skin.Second).Grow()).Pad(12, 7, 12, 7), () => { Here.Do(() => Thread.GoTo(e)); _pinAt++; PinBar(); }, 0).Called($"Pinned: {Acts.Snippet(e, 160)}").Id("pinned");
        _pinned.Child = new Border { Child = line, BorderBrush = Skin.Line, BorderThickness = new(0, 0, 0, 1), Background = Skin.Canvas };
    }

    public void Start() { Chat.Start(); Films(); Thread.Refresh(); this.Later(Composer.Focus_, DispatcherPriority.ContextIdle); }
    private void Came(Entry _) => Thread.Arrived();
    public void Close() { Here.Calls.Changed -= Going; Chat.Changed -= OnChat; Chat.Arrived -= Came; Chat.Ran -= Ran; Chat.Interface.Said -= Say.Line_; _repo.DoingChanged -= Does; _repo.HomeChanged -= Knows; _blocks.Changed -= Blocks_; _panel?.Sheet.Close(); Composer.Close(); Chat.Stop(); Player.Stop(); }

    private void Over(object s, DragEventArgs e)
    {
        var files = e.Data.GetDataPresent(DataFormats.FileDrop);
        e.Effects = files || e.Data.GetDataPresent(DataFormats.UnicodeText) ? DragDropEffects.Copy : DragDropEffects.None;
        _drop.Show(files);
        e.Handled = true;
    }

    private void OnChat(Part p)
    {
        if ((p & (Part.Thread | Part.Live | Part.Typing | Part.Header)) != 0) { Thread.Refresh(); Middle(); }
        if (p.HasFlag(Part.Thread) && !Chat.Loading) Pins();
        if ((p & (Part.Header | Part.Live | Part.Typing)) != 0) Head();
        if ((p & (Part.Header | Part.Thread)) != 0) Foot();
        if (p.HasFlag(Part.Custom)) { Head(); Thread.Again(); }
        // Also when the names of those in a group arrive.
        if ((p & (Part.Custom | Part.Header)) != 0) Custom();
        if (Chat.Gone && p.HasFlag(Part.Header)) Here.Shell.LeaveChat(Chat.Key);
    }

    /// <summary>The thread, or what stands in for it while there is nothing in it.</summary>
    private void Middle()
    {
        FrameworkElement want = Chat.Shut && !_unfolded ? new Border() : Chat.Entries.Count > 0 || Chat.Calls.Shown.Count > 0 || Chat.Out.Count > 0 || Chat.Live is not null || Chat.Blocked is not null ? Thread
            : Chat.Problem is { } bad ? Empty("cloud-slash", "This chat can’t be read now", bad, Btn("Try again", Kind.Second, null, () => _ = Chat.Load()))
            : Chat.Loading ? new Dots { HorizontalAlignment = HorizontalAlignment.Center }
            : Col(12, new Avatar(Chat.Who, 72).Middle(), Ai.Beside(Title(Chat.Title).Middle(), Chat.Who), Small(Chat.Silicon ? Chat.Spec?.Description.OrNull() ?? "Say hello." : "Say hello.").With(t => t.TextAlignment = TextAlignment.Center).AtMost(360).Middle()).At(HorizontalAlignment.Center, VerticalAlignment.Center);
        if (want is Thread_ && _middle.Child is Thread_) return;
        _middle.Child = want;
    }

    // ---------- the header ----------

    private bool Can(string part) => !Chat.Interface.Now.Hides(part);

    public static (string Words, Brush Dot)? StateOf(string? state) => state switch
    {
        null or "" => null, "running" => ("Online", Skin.Good), "starting" => ("Starting…", Skin.Warn), "paused" => ("Paused", Skin.Faint), "stopped" => ("Stopped", Skin.Faint), "crashed" or "error" or "failed" => ("Stopped working", Skin.Bad),
        _ => (char.ToUpperInvariant(state[0]) + state[1..], Skin.Faint),
    };

    // What it is at changes every few seconds: only its dot and these words are drawn again for it.
    private Avatar? _face;
    private TextBlock? _under;
    // Which silicons are theirs can be known only after the chat is drawn: the mark "AI" goes by it.
    private string _made = Made();
    private static string Made() => string.Join('|', Here.Repo.Silicons.Where(s => Here.Repo.Made(s.Who)).Select(s => s.Id));
    private void Knows() { var now = Made(); if (now == _made) return; _made = now; Head(); Middle(); Thread.Again(); }
    private void Does(string handle) { if (handle == Chat.Handle) How(); }

    private void How()
    {
        var c = Chat;
        var state = c.Silicon ? StateOf(c.State) : null;
        // Answering this carbon, its steps are in the chat already; what it does otherwise is in Beetle's own few words.
        var doing = c.Silicon && Can("activity") ? Here.Repo.DoingOf(c.Handle, c.State) : null;
        if (c.Live is not null) doing = new Doing("Working", null);
        if (_under is not null) _under.Text = c.Typing.Names.Count > 0 && !c.Group ? "Typing…" : c.Live is not null ? "Working" : c.Disconnected ? "Connecting…" : doing?.Say ?? state?.Words ?? (c.Group && c.Info is { } i ? i.Number().Words : c.Who.Id);
        _face?.State(Can("status") ? state?.Dot : null, Can("status") ? doing : null);
    }

    private void Head()
    {
        var c = Chat;
        _face = Can("avatar") ? new Avatar(c.Who, 36) : null;
        _under = Can("status") ? Tiny("").Id("chat-state") : null;
        How();
        var custom = c.Interface.Now;
        var who = Tap(Row(11, _face, Col(0, c.Group ? Text(c.Title, 16, null, FontWeights.SemiBold, false) : Ai.Beside(Text(c.Title, 16, null, FontWeights.SemiBold, false), c.Who), _under).At(v: VerticalAlignment.Center)), () => Side("info"), 10, new(7, 5, 12, 5)).Called($"About {c.Title}{(!c.Group && Ai.Needs(c.Who) ? ", AI" : "")}").Id("chat-title");
        var acts = Row(1);
        var own = custom.At("header").ToList();
        var room = _wide == 1 ? 1 : 4;
        foreach (var a in own.Take(room)) acts.Children.Add(ActionButton(a, () => Run(a)));
        // A column the window has no room for gets a button, so that nobody loses it.
        if (_wide == 1) foreach (var p in custom.Panels.Where(p => p.Place == "sidebar" && own.Take(room).All(a => a.Opens != p.Id))) acts.Children.Add(IconBtn(Skin.HasIcon(p.Icon) ? p.Icon! : "squares-four", p.Title, () => OpenPanel(p), 36));
        if (c.Live is not null && c.Silicon) acts.Children.Add(IconBtn("stop", "Stop the reply", () => _ = c.StopReply(), 36).Counts("composer.stop"));
        if (!c.Shut && Can("call") && (c.Cid is not null || c.Silicon))
        {
            acts.Children.Add(IconBtn("phone", "Call", () => Call(), 36).Id("call"));
            if (_films) acts.Children.Add(IconBtn("video-camera", "Video call", () => Call(true), 36).Id("video-call"));
        }
        Press more = null!;
        more = IconBtn("dots-three", "More", () => Menu([.. Rest(own.Skip(room))]).Open(more), 36).Id("chat-more");
        acts.Children.Add(more);
        _sideTurn = Mirrored(IconBtn("sidebar-simple", "Hide side panel", TurnSide, 36)).Id("side-panel");
        acts.Children.Add(_sideTurn);
        Sides();
        _head.Child = new Border { BorderBrush = Skin.Line, BorderThickness = new(0, 0, 0, 1), Child = Row(6, who.Left().Grow(), acts.At(v: VerticalAlignment.Center)).Pad(7, 0, 9, 0), MinHeight = 52, Background = Skin.White };
    }

    public static Press ActionButton(ChatAction a, Action go, bool row = false)
    {
        var ink = Tones.Text(a.Color) is { } t ? Skin.Of(t) : Skin.Ink;
        return Skin.HasIcon(a.Icon) ? row ? Composer.Tool(a.Icon!, a.Label, go, ink) : IconBtn(a.Icon!, a.Label, go, 36, ink) : Btn(a.Label, Kind.Quiet, null, go).With(b => { b.Padding = new(9, 0, 9, 0); ((TextBlock)((Flex)b.Content).Children[0]).Foreground = ink; if (row) Composer.OfRow(b); });
    }

    private IEnumerable<object?> Rest(IEnumerable<ChatAction> own)
    {
        var (c, f) = (Chat, Here.Repo.Features);
        foreach (var a in own) yield return Item(a.Label, Skin.HasIcon(a.Icon) ? a.Icon : "squares-four", () => Run(a));
        if (f.Search) yield return Item("Search", "magnifying-glass", () => Side("search"), keys: "Ctrl+F").Counts("chat.search");
        if (f.Shared) yield return Item("Shared files", "files", () => Side("shared")).Counts("chat.shared");
        if (f.Pins) yield return Item("Pinned messages", "push-pin", () => Side("pins")).Counts("chat.pinned");
        if (c.Item is { } it) yield return Item(it.Muted ? "Unmute" : "Mute", it.Muted ? "bell" : "bell-slash", () => _ = Here.Repo.Mute(it, !it.Muted));
        yield return Item("Chat info", "info", () => Side("info")).Counts("chat.info");
        yield return new Separator();
        yield return More("More", "dots-three", [.. Rarer().OfType<object>()]);
    }

    /// <summary>One step further: what is done to a chat once in a while.</summary>
    private IEnumerable<object?> Rarer()
    {
        var c = Chat;
        if (c is { Silicon: true, Guest: false })
        {
            if (Can("settings")) yield return Item("Settings", "gear-six", () => Here.Shell.Go("silicon/" + c.Handle));
            if (c.MayLetIn && Can("share")) yield return Item("Share", "user-plus", () => LetIn.Ask(c.Handle)).Counts("silicon.share");
            yield return Item("Start fresh", "note-pencil", Fresh).Counts("composer.fresh");
        }
        else if (c.MayLetIn && Can("share")) yield return Item("Share", "user-plus", () => LetIn.Ask(c.Handle)).Counts("silicon.share");
        var item = c.Item;
        if (item is not null)
        {
            yield return Item(item.Pin is null ? "Pin to the top" : "Unpin", "push-pin", () => _ = Here.Repo.Pin(item, item.Pin is null));
        }
        yield return Item("Open in its own window", "arrow-square-out", () => Views.ChatWindow.Open(c.Key)).Counts("chat.window");
    }

    public void Call(bool video = false) { var c = Chat; if (c.Cid is { } || c.Silicon) Here.Calls.Place(c.Key, c.Title, c.Who, c.Group, video); }

    // A call that goes on in this group without them, while they are on none.
    private GroupCall? _goes;
    private void Going()
    {
        var c = Here.Calls.Busy ? null : Here.Calls.Going(Chat.Key);
        if (c?.Words() == _goes?.Words() && c?.RingId == _goes?.RingId && c?.Video == _goes?.Video) return;
        _goes = c;
        _going.Child = c is null ? null : GoingStrip.Make(c, () => Call());
    }

    // Whether there is a person here to see, or a silicon that can, and a Ring that has video.
    private bool _films;
    private async void Films() { if (await Here.Calls.Films(Chat.Key) != _films) { _films = !_films; Head(); } }

    private async void Fresh()
    {
        if (await Here.Shell.Confirm("Start fresh?", $"{Chat.Title} forgets this conversation and starts a new one. Your messages stay here.", "Start fresh")) await Chat.Fresh();
    }

    // ---------- the foot: writing, picking messages, or a chat that asks ----------

    private string _footIs = "";
    private void Foot()
    {
        var want = Selecting ? "select" : Chat.Shut ? "shut" : Chat.Asked ? "asked" : "write";
        if (want == _footIs && want is not ("select" or "shut")) return;
        _footIs = want;
        _foot.Child = want switch
        {
            "select" => Picking(),
            "shut" => Shut(),
            "asked" => Round(Col(12, Text($"{Chat.Title} wants to chat with you", 15, null, FontWeights.SemiBold).Middle(), Row(8, Blocking.About(Chat.Who) ? Btn("Block", Kind.Quiet, null, () => Blocking.Ask(Chat.Who)).Id("block") : null, Btn("Remove", Kind.Danger, null, () => _ = Chat.RemoveChat()), Btn("Accept", Kind.Primary, null, () => _ = Chat.Keep()).Id("accept-chat")).Middle(), Tiny("Answering also accepts.").Middle()), Skin.Canvas, 16, new(16), Skin.Line).Pad(22, 0, 22, 18),
            _ => Composer,
        };
    }

    // They blocked whoever this is with: it is folded up, and stays so until they want to read it.
    private bool _unfolded;
    private FrameworkElement Shut()
    {
        var all = Here.Hub.Trust.Blocks.Words;
        return Round(Row(8, Text(TrustWords.Filled(all.S("done"), ("name", Chat.Title)), 14.5).Grow(), Btn(_unfolded ? "Hide messages" : "Show messages", Kind.Second, null, () => { _unfolded = !_unfolded; _footIs = ""; Middle(); Foot(); if (_unfolded) Thread.ToEnd(); }).Id("shut-show"),
            Btn(all["unblock"].Said("button") ?? "Unblock", Kind.Second, null, () => Blocking.Undo(Chat.Who)).Id("unblock")).Breaks(120), Skin.Canvas, 16, new(16, 9, 9, 9), Skin.Line).Pad(22, 0, 22, 16).Id("shut");
    }
    private void Blocks_() { _unfolded = false; _footIs = ""; Head(); Foot(); Middle(); Thread.Again(); }

    private FrameworkElement Picking()
    {
        var list = Chat.Entries.Where(e => _picks.Contains(e.Id)).ToList();
        var dm = Here.Repo.Features.Dm;
        var held = list.Count > 0 && list.All(e => Acts.Held(e, dm));
        void Do_(Action go) { go(); Select(false); }
        return Round(Row(8, Text($"{list.Count} picked", 14.5, null, FontWeights.Medium).Grow(), Btn("Copy", Kind.Second, "copy", () => Do_(() => Pasteboard.Put(Acts.CopyAll(list)))).With(b => b.IsEnabled = list.Count > 0),
            Btn("Forward", Kind.Second, "arrow-bend-up-right", () => { Forward(list); }).With(b => b.IsEnabled = held), Btn("Delete", Kind.Danger, "trash", () => Delete([.. list.Select(e => e.Id)])).With(b => b.IsEnabled = held && list.All(e => e.Deletable)),
            Btn("Done", Kind.Quiet, null, () => Select(false))), Skin.White, 16, new(14, 9, 9, 9), Skin.Line).Pad(22, 0, 22, 16);
    }

    private void Select(bool on) { Selecting = on; _picks.Clear(); Thread.Again(); Foot(); }
    public bool Picked(Entry e) => _picks.Contains(e.Id);
    public void Pick(Entry e) { if (!_picks.Remove(e.Id)) _picks.Add(e.Id); Thread.Again(); Foot(); }

    // ---------- what a message is asked to do ----------

    public void React(Entry e, React r) => _ = Chat.React(e, r);
    public void PickEmoji(Entry e, UIElement by) => Pickers.Emoji(by, (x, image) => React(e, new React(x, image)));
    public void GoTo(string id) { if (!Thread.Go(id) && Chat.Entries.FirstOrDefault(e => e.Reply?.Id == id) is { }) _ = Older(id); }
    private async Task Older(string id) { for (var i = 0; i < 30 && Chat.HasOlder; i++) { await Chat.LoadOlder(); if (Thread.Go(id)) return; } Say.Line("That message is not here any more."); }

    public void Person(string id)
    {
        if (id == Here.Repo.MyId) return;
        if (Here.Repo.Items.FirstOrDefault(i => i.AccountId == id && !i.IsGroup) is { } item) { if (item.Key != Chat.Key) Here.Shell.OpenChat(item.Key); else Side("info"); return; }
        PersonCard.Open(Chat.Known(id) ?? new Who(id, id));
    }

    public void Do(Act act, Entry e)
    {
        switch (act)
        {
            case Act.Reply: Chat.StartReply(e); Composer.Focus_(); break;
            case Act.Copy: if (Pasteboard.Put(Acts.Copyable(e))) Say.Line("Copied."); break;
            case Act.Forward: Forward([e]); break;
            case Act.Edit: Chat.StartEdit(e); Composer.Focus_(); break;
            case Act.Pin: _ = Chat.Pin(e, true); break;
            case Act.Unpin: _ = Chat.Pin(e, false); break;
            case Act.Select: Selecting = true; _picks.Clear(); _picks.Add(e.Id); Thread.Again(); Foot(); break;
            case Act.Save: if (Acts.Saved(e) is { } a) Here.Do(() => ChatFiles.Save(a)); break;
            case Act.Report: ReportSheet.Open(About.Message(Chat.Cid ?? Chat.Key, e.Id)); break;
            case Act.Delete: Delete([e.Id]); break;
            case Act.Info: Here.Shell.Sheet("Info", Facts(Acts.InfoRows(e, FromOf(e)))); break;
            case Act.Reactions: Here.Shell.Sheet("Reactions", Card([.. e.Reactions.SelectMany(r => (r.Who.Count > 0 ? r.Who : [.. r.Names.Select(n => new Who("", n))]).Select(w => (UIElement)ListRow(w.Label, null, null, new Avatar(w, 30), Emoji.Show(r.Emoji, 20, r.Image))))])); break;
            case Act.Edits: Here.Shell.SheetFrom("Earlier versions", async () => { var r = await Chat.Edits(e); return Col(10, [.. r["versions"].Items.Reverse().Select((x, i) => (UIElement)Col(3, Tiny((i == 0 ? "Now" : When.Exact(x.So("at")) ?? "Earlier")), Round(Rich.Make(x.S("text"), new RichHow(Skin.Ink, e.Marked)), Skin.Muted, 12, new(11, 8, 11, 8))))]); }); break;
            case Act.Pack: if (StickerPacks.From(e.Attachments.FirstOrDefault(), Here.Repo.Features) is { } pack) StickerSheet.Pack(pack); break;
            case Act.Inspect: Here.Shell.SheetFrom("Inspect", async () =>
            {
                J? got = null;
                try { got = await Chat.Inspect(e); } catch (ApiError) { }
                return Col(12, Facts(Acts.InspectFacts(e, got)), Rich.Code(Acts.InspectJson(e, got)));
            }, 620); break;
        }
    }

    private string FromOf(Entry e) => e.Mine ? "You" : e.Role == "silicon" ? Chat.Title : e.From?.Label ?? "Someone";
    private static FrameworkElement Facts(IEnumerable<(string, string)> rows) => Card([.. rows.Select(r => (UIElement)Row(12, Small(r.Item1).Wide(120).Top(), new Selectable { Text = r.Item2, FontFamily = Skin.Font, FontSize = 14, Foreground = Skin.Ink, TextWrapping = TextWrapping.Wrap }.Grow()).Pad(14, 8))]);

    private async void Delete(List<string> ids)
    {
        if (ids.Count == 0 || !await Here.Shell.Confirm(SureWords.Delete(ids.Count, Chat.Key.StartsWith("s:", StringComparison.Ordinal) ? Chat.Title : null, Chat.Blocked is null && Chat.Entries.Where(e => ids.Contains(e.Id)).All(e => e.Mine)))) return;
        Select(false);
        await Chat.Remove(ids);
    }

    private void Forward(List<Entry> list)
    {
        var to = new List<string>();
        var stamp = Guid.NewGuid().ToString("N");
        ISheet sheet = null!;
        var go = Btn("Forward", Kind.Primary);
        go.IsEnabled = false;
        go.Does(async () =>
        {
            var items = Here.Repo.Items.Where(i => to.Contains(i.Key)).ToList();
            var r = await Here.Api.Post("/api/chat/forward", Acts.ForwardBody(Chat.Key, list.Select(e => e.Code!), items, stamp));
            var sent = r.Io("sent") ?? items.Count;
            sheet.Close();
            Select(false);
            Say.Line(Acts.ForwardSaying(sent, items.Count, r["failed"].Items.FirstOrDefault()?.Said("message")));
        });
        sheet = Here.Shell.Sheet("Forward to", Col(12, Pickers.People(q => Task.FromResult(Acts.ForwardTargets(Here.Repo.Items, q).Select(i => (i.Key, i.Who with { Name = i.Name }, "")).ToList()), [], p => { to = [.. p.Select(x => x.Id)]; go.IsEnabled = to.Count > 0; }), go));
    }

    // ---------- "/" ----------

    private void Ran(Command cmd, string rest)
    {
        switch (cmd.Name)
        {
            case "new-session": Fresh(); break;
            case "call": Call(); break;
            case "stop": _ = Chat.StopReply(); break;
            case "model":
                var names = Chat.Models().Names;
                if (rest.Length > 0 && names.FirstOrDefault(n => n.Contains(rest, StringComparison.OrdinalIgnoreCase)) is { } m) { Chat.Model = m; OnChat(Part.Composer); Say.Line($"Next messages go to {m}."); break; }
                ISheet s = null!;
                s = Here.Shell.Sheet("Model", Card([.. names.Select(n => (UIElement)ListRow(n, null, null, null, n == Chat.Model ? Icon("check", 16, Skin.Accent) : null, () => { Chat.Model = n; s.Close(); Composer.Focus_(); }))]));
                break;
            case "gif": Composer.PickGif(); break;
            case "sticker": Composer.PickSticker(); break;
            case "briefcase": Composer.PickBriefcase(); break;
            case "emoji": Composer.PickEmoji(); break;
            case "attach": Composer.PickFiles(); break;
            case "voice": Composer.Record(); break;
            case "camera": Composer.TakePhoto(); break;
            case "pinned": Side("pins"); break;
            case "shared": Side("shared"); break;
            case "search": Side("search", rest); break;
            case "settings": Here.Shell.Go("silicon/" + Chat.Handle); break;
            case "share": LetIn.Ask(Chat.Handle); break;
            case "info": Side("info"); break;
        }
    }

    // ---------- beside it ----------

    /// <summary>Opens one of the chat's side pages, or closes it when it is already open.</summary>
    public void Side(string? what, string query = "")
    {
        if (what == _open && query.Length == 0) what = null;
        _open = what;
        _side.Child = what is null ? null : new Border { Width = 344, BorderBrush = Skin.Line, BorderThickness = new(1, 0, 0, 0), Background = Skin.Canvas, Child = new SidePage(this, what, query) };
        Custom();
        if (what is null) Composer.Focus_();
    }

    // ---------- what a silicon added ----------

    // What they have open and half written in each panel, wherever it is shown.
    private readonly Dictionary<string, Held> _held = [];
    private readonly Dictionary<string, Board> _strips = [], _columns = [];
    private (Board Board, ISheet Sheet)? _panel;

    private void Custom()
    {
        var c = Chat.Interface.Now;
        Place(_banners, _strips, c.Panels.Where(p => p.Place == "banner").ToList(), (p, x) => new Border { Child = Named(p, x), Padding = new(20, 9, 20, 9), Background = Skin.Canvas, BorderBrush = Skin.Line, BorderThickness = new(0, 0, 0, 1) }, all => Col(0, all));
        Place(_custom, _columns, _wide == 1 || _open is not null ? [] : c.Panels.Where(p => p.Place == "sidebar").ToList(), (p, x) => Col(12, Head(p), x),
            all => new Border { BorderBrush = Skin.Line, BorderThickness = new(1, 0, 0, 0), Background = Skin.Canvas, Child = Scroll(Col(24, all).Pad(18)) });
        Sides();
        // One that is open changes as its silicon changes it, and closes only when it is gone.
        if (_panel is { } open)
        {
            if (c.Panel(open.Board.Is!.Id) is { } p) { open.Sheet.Name(p.Title); open.Board.Show(p, With_(p)); }
            else open.Sheet.Close();
        }
        Background = Tones.Ground(c.Theme.GetValueOrDefault("bg")) is { } bg ? Skin.Of(bg) : Skin.White;
    }

    /// <summary>The panels that are always there. The place itself is put together again only when there are others in it, or in another order.</summary>
    private void Place(Border at, Dictionary<string, Board> had, IReadOnlyList<Core.Panel> now, Func<Core.Panel, FrameworkElement, FrameworkElement> frame, Func<UIElement[], FrameworkElement> around)
    {
        foreach (var gone in had.Keys.Where(k => now.All(p => p.Id != k)).ToList()) had.Remove(gone);
        foreach (var p in now) { if (!had.TryGetValue(p.Id, out var b)) had[p.Id] = b = new Board(From, frame); b.Show(p, With_(p)); }
        var ids = string.Join(' ', now.Select(p => p.Id));
        if (ids == (at.Tag as string ?? "")) return;
        at.Tag = ids;
        foreach (var b in had.Values) (b.Parent as Panel)?.Children.Remove(b);
        at.Child = now.Count == 0 ? null : around([.. now.Select(p => (UIElement)had[p.Id])]);
    }

    private FrameworkElement Head(Core.Panel p) => Row(8, Skin.HasIcon(p.Icon) ? Icon(p.Icon, 18) : null, Named(p, Title(p.Title)));
    private string? Maker(Core.Panel p) => Chat.Interface.Group && p.By is { } by ? Chat.Known(by)?.Label : null;
    private FrameworkElement Named(Core.Panel p, FrameworkElement x) => Maker(p) is { } name ? Col(1, x, Tiny(name)) : x;
    private PanelFrom From(Core.Panel p)
    {
        if (!_held.TryGetValue(p.Id, out var held)) _held[p.Id] = held = new();
        return new(Chat, p, Goes) { Held = held };
    }
    // What a panel is drawn with besides itself: its colour, who made it, and whether the people in the group are known yet.
    private string With_(Core.Panel p) => $"{Chat.Interface.Now.Theme.GetValueOrDefault("accent")}|{Maker(p)}|{Chat.Info?.Members.Count}";

    public void OpenPanel(Core.Panel p)
    {
        _panel?.Sheet.Close();
        var board = new Board(From, (now, x) => Maker(now) is { } name ? Col(10, Tiny(name), x) : x);
        board.Show(p, With_(p));
        var sheet = Here.Shell.Sheet(p.Title, board, 460, () => { if (_panel?.Board == board) _panel = null; });
        _panel = (board, sheet);
    }

    private void Goes(Core.Panel p, Node n)
    {
        if (n.Raw.B("closes")) _panel?.Sheet.Close();
        if (n.Raw.Said("sends") is { } words) { Chat.Say(words); Thread.ToEnd(); }
        if (n.Raw.Said("opens") is { } id && Chat.Interface.Now.Panel(id) is { } to) Show(to);
    }

    /// <summary>
    /// A panel someone asked for: over the chat, or in the column beside it when it is there already and there is something to do in it.
    /// <paramref name="turn"/>: the chat's own button for it, which puts the column away too.
    /// </summary>
    private void Show(Core.Panel p, bool turn = false)
    {
        if (_columns.ContainsKey(p.Id) && Chat.Interface.Now.SideCloses && (turn || !_sideIs.Open)) { TurnSide(); if (!_sideIs.Open) return; UpdateLayout(); }
        if (_columns.GetValueOrDefault(p.Id) is { } there && there.MoveFocus(new TraversalRequest(FocusNavigationDirection.First))) there.BringIntoView();
        else OpenPanel(p);
    }

    public void Run(ChatAction a, Entry? about = null)
    {
        if (a.Opens is { } id && Chat.Interface.Now.Panel(id) is { } p) Show(p, true);
        else if (a.Sends is { } words) { Chat.Say(words); Thread.ToEnd(); }
        else if (a.Tells) _ = Chat.Interface.Tap(a, about);
    }

    /// <summary>Esc: closes what is on top in this chat, one thing at a time. False when there is nothing but the chat.</summary>
    public bool Back()
    {
        if (Chat.Suggestions.Count > 0) Chat.CloseSuggestions();
        else if (Selecting) Select(false);
        else if (_open == "search") Side(null);
        else if (Composer.Back()) { }
        else if (_open is not null) Side(null);
        else return false;
        return true;
    }

    protected override void OnPreviewKeyDown(KeyEventArgs e)
    {
        base.OnPreviewKeyDown(e);
        if (e.Key == Key.F && Keyboard.Modifiers == ModifierKeys.Control && Here.Repo.Features.Search) { e.Handled = true; Side("search"); }
        else if (e.Key == Key.I && Keyboard.Modifiers == ModifierKeys.Control) { e.Handled = true; Side("info"); }
    }
}
