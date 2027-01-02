using Beetle.App.Sys;

namespace Beetle.App.Views;

/// <summary>A part of Settings made of rows. Each row that can be looked for has a name here (<see cref="SettingsThings"/>).</summary>
public abstract class RowsPart(string title) : Page_(title, 680)
{
    protected static Prefs Prefs => Here.Hub.Prefs;
    /// <summary>A row the search leads to.</summary>
    protected static Border Mark(string name, FrameworkElement row) => Round(row, Skin.Clear, 12).Id("set-" + name);
    protected static UIElement Pref(string name, string key, string title, string? about) =>
        Mark(name, ListRow(title, about, null, null, Toggle(Prefs.On(key, true), on => Prefs[key] = on, title).Id("pref-" + key)));
    protected static FrameworkElement Under_(string words) => Small(words).Pad(4, 8, 0, 0);
}

public sealed class GeneralPart : RowsPart
{
    private readonly Border _keys = new();

    public GeneralPart() : base("General")
    {
        Shortcut();
        Body.Child = Col(0,
            Section("Look"),
            Card(Mark("text", ListRow("Text size", "Of the words in your chats", null, null, Choice(ChatSize.All, Prefs["chat_size"].Text ?? "usual", to => { Prefs["chat_size"] = to == "usual" ? null : to; Here.Shell.Again(); }).Called("Text size").Id("text-size"))), new CelebrateRows()),
            Section("This PC"),
            Card(Mark("startup", ListRow("Open Beetle when Windows starts", "It starts small, in the taskbar.", null, null, Toggle(Startup.On, on => Startup.On = on, "Open Beetle when Windows starts"))),
                Mark("awake", ListRow("Keep the PC awake while a silicon works on it", null, null, null, Toggle(Prefs.On("awake", true), on => { Prefs["awake"] = on; Awake.Look(); }, "Keep awake"))),
                Mark("hotkey", _keys),
                Mark("explorer", ListRow("“Send with Beetle” in File Explorer", "In a file’s right-click menu.", null, null, Toggle(ExplorerMenu.On, on => ExplorerMenu.On = on, "Send with Beetle"))),
                ListRow("Keyboard shortcuts", "Every key Beetle knows", click: () => Here.Shell.Go("settings/help"))));
    }

    private void Shortcut()
    {
        var had = Prefs["hotkey"].Text;
        var box = new Box { Text = had ?? "", Hint = "Press the keys", IsReadOnly = true, Width = 170 }.Id("hotkey");
        box.PreviewKeyDown += (_, e) =>
        {
            e.Handled = true;
            var k = e.Key == Key.System ? e.SystemKey : e.Key;
            if (k is Key.Back or Key.Delete or Key.Escape) { Prefs["hotkey"] = J.Null; HotKey.Set(null); Shortcut(); return; }
            if (k is Key.LeftCtrl or Key.RightCtrl or Key.LeftAlt or Key.RightAlt or Key.LeftShift or Key.RightShift or Key.LWin or Key.RWin or Key.Tab || Keyboard.Modifiers is ModifierKeys.None or ModifierKeys.Shift) return;
            var words = HotKey.Say(Keyboard.Modifiers, k);
            if (!HotKey.Set(words)) { Say.Line("Another app has that one."); HotKey.Set(had); return; }
            Prefs["hotkey"] = words;
            box.Text = words;
        };
        _keys.Child = ListRow("Bring Beetle up from anywhere", "Press the keys you want. Delete takes them away.", null, null, box);
    }
}

public sealed class NotificationsPart : RowsPart
{
    private readonly Border _still = new(), _phone = new(), _chats = new();
    private Switch? _waits;
    private bool _changing, _every;
    private string _drawn = "";

    public NotificationsPart() : base("Notifications")
    {
        var loud = LoudPart.Belongs;
        var others = loud ? new LoudOthers() : null;
        Body.Child = Col(0,
            Toasts.Off ? Note("Windows keeps Beetle’s notifications off. Turn on Beetle in its settings.").Pad(0, 14, 0, 0) : null,
            Section("On this PC"),
            Card(Pref("notify", "notify", "Notify me", "While Beetle is behind another app or its window is closed"), Pref("words", "notify_words", "Show what they say", "Off: only who wrote"), Pref("sound", "notify_sound", "Sounds", "When a message comes in"),
                Mark("still", _still), ListRow("Windows’ own settings for Beetle", null, null, null, Btn("Open", Kind.Second, null, () => Settings_.Open("ms-settings:notifications")))),
            loud ? Section($"{(Here.Repo.Space.IsOrg ? Here.Repo.Space.Name : "This account")}, on all your devices") : null, loud ? Mark("loud", new LoudPart(Here.Hub)) : null,
            others is { Any: true } ? Section("Your other accounts") : null, others is { Any: true } ? Mark("loud-others", others) : null,
            _phone, Section("Each chat"), _chats,
            Under_("A chat that is off says nothing on any of your devices. It still counts what’s new, and calls still ring."));
        Still();
        Chats();
        While(Here.Pc, x => x.Changed += Phone, x => x.Changed -= Phone);
        While(Here.Repo, x => x.RailChanged += Chats, x => x.RailChanged -= Chats);
        Phone();
        // It may have been changed on another device.
        _ = Here.Pc.Reread();
    }

    private void Still()
    {
        var s = Stillness.Of(Prefs["still"]);
        void Set(Stillness to) { Prefs["still"] = to.Json; Still(); }
        static string Clock(int m) => DateTime.Today.AddMinutes(m).ToString("t");
        Press At(int now, string name, Action<int> pick) => Choice([.. Enumerable.Range(0, 48).Select(n => (Value: $"{n * 30}", Words: Clock(n * 30)))], $"{now}", v => pick(int.Parse(v, System.Globalization.CultureInfo.InvariantCulture)), Clock(now)).Called(name);
        _still.Swap(Col(0, ListRow("Quiet hours", "Messages come without a sound or a banner. Calls, and questions that wait for you, still do.", null, null, Toggle(s.On, on => Set(s with { On = on }), "Quiet hours").Id("quiet-hours")),
            s.On ? Row(8, Small(s.Holds(DateTime.Now) ? "Quiet now" : "From and to").Grow(), At(s.From, "From", m => Set(s with { From = m })), Small("to"), At(s.To, "To", m => Set(s with { To = m }))).Pad(14, 0, 14, 10) : null));
    }

    /// <summary>For the person, not for this PC. Only where there is a phone with Beetle to be quiet.</summary>
    private void Phone()
    {
        var a = Here.Pc.State["attention"];
        if (!a.IsObject || Here.Pc.State["devices"].Items.All(d => d.B("computer"))) { _phone.Child = null; _waits = null; return; }
        if (_changing) return;
        var on = a.S("phone") != "always";
        if (_waits is not null) { _waits.IsChecked = on; return; }
        _waits = Toggle(on, async to =>
        {
            _changing = true;
            try { await Here.Api.Put("/api/phone/attention", J.Obj(("phone", to ? "waits" : "always"))); await Here.Pc.Reread(); }
            catch (ApiError e) { Say.Line(e.Saying); }
            _changing = false;
            Phone();
        }, "Keep my phone quiet while I’m at a computer").Id("quiet-phone");
        _phone.Child = Col(0, Section("Your phone"), Card(Mark("phone", ListRow("Keep my phone quiet while I’m at a computer", "What you haven’t read reaches it when you leave.", null, null, _waits))));
    }

    private void Chats()
    {
        var all = Here.Repo.Items.Where(i => !i.Unfinished).ToList();
        var sign = _every + string.Join('|', all.Select(i => $"{i.Key}{i.Name}{i.Muted}"));
        if (sign == _drawn) return;
        _drawn = sign;
        if (all.Count == 0) { _chats.Child = Small("You have no chats yet.").Pad(4, 0); return; }
        // One that is looked for is there to be found.
        var shown = _every ? all : [.. all.Take(8), .. all.Skip(8).Where(i => i.Muted)];
        _chats.Swap(Col(6, Card([.. shown.Select(i => (UIElement)Mark("chat-" + i.Key, ListRow(i.Name, null, null, new Avatar(i.Who, 28), Toggle(!i.Muted, on => _ = Here.Repo.Mute(i, !on), $"Notify me of {i.Name}").Id("chat-on:" + i.Key))))]),
            shown.Count < all.Count ? Btn($"Show all {all.Count}", Kind.Quiet, null, Every).Left().Id("all-chats") : null));
    }

    /// <summary>Every chat, also those far down: the search leads to any of them.</summary>
    public void Every() { _every = true; Chats(); }
}

public sealed class CallsPart : RowsPart
{
    public CallsPart() : base("Calls")
    {
        void Draw()
        {
            var calls = Here.Calls;
            UIElement Sense(string name, string icon, string what, string page) => ListRow(name, Privacy.Denied(what) ? "Windows keeps it from apps now" : "Windows lets Beetle use it in a call", icon, null, Btn("Windows settings", Kind.Second, null, () => Settings_.Open(page)));
            var agreed = calls.Notice.Agreed;
            Body.Child = Col(0,
                Section("On this PC"),
                Card(Mark("rings", ListRow("Ring on this PC", "Calls ring here while Beetle is open. Turned off, a call only shows in Beetle, without a sound.", null, null, Toggle(calls.Aloud, on => Prefs["ring_here"] = on, "Ring on this PC").Id("ring-here")))),
                Section("Camera and microphone"),
                Mark("camera", Card(Sense("Microphone", "microphone", "microphone", "ms-settings:privacy-microphone"), Sense("Camera", "video-camera", "webcam", "ms-settings:privacy-webcam"))),
                Section("Recording"),
                Card(Mark("recording", ListRow("Calls are recorded and written down", agreed ? "You said yes to this, and to silicons seeing your camera or your screen while you share them." : "Beetle tells you all of it before your next call, and asks.", null, null,
                    agreed || calls.Notice.Before ? Btn("Ask me again", Kind.Second, null, () => { calls.Notice.AskAgain(); Say.Line("Beetle asks you again before your next call."); Draw(); }).Id("ask-recording") : null))));
        }
        Draw();
    }
}

public sealed class StoragePart : RowsPart
{
    public StoragePart() : base("Storage")
    {
        void Draw(long? size) => Body.Child = Col(0,
            Section("On this PC"),
            Card(Mark("kept", ListRow("Pictures and files on this PC", size is { } n ? $"{Words.Bytes(n)} kept so that chats open at once. They come back when you look at them." : "Counting…", null, null, Btn("Free up", Kind.Second).Does(async () => { await Task.Run(Clear); Say.Line("Done."); Count(); })))),
            Section("Your chats"),
            Card(Mark("save", ListRow("Save a chat as a file", "Every message in it, to read or to keep", "download-simple", click: SaveChat.Open))));
        async void Count() => Draw(await Task.Run(Size));
        Draw(null);
        Count();
    }

    private static long Size() { try { return new DirectoryInfo(Here.Hub.Places.Cache).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length); } catch (IOException) { return 0; } catch (UnauthorizedAccessException) { return 0; } }
    private static void Clear() { foreach (var f in Directory.EnumerateFiles(Here.Hub.Places.Cache, "*", SearchOption.AllDirectories)) try { File.Delete(f); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }
}

/// <summary>Which chat, and how: then where to put it.</summary>
public static class SaveChat
{
    public static void Open()
    {
        var chats = Here.Repo.Items.Where(i => !i.Unfinished).ToList();
        if (chats.Count == 0) { Say.Line("You have no chats yet."); return; }
        var (key, kind) = (Here.Shell.Chat?.Chat.Key is { } now && chats.Any(c => c.Key == now) ? now : chats[0].Key, "txt");
        var stop = new CancellationTokenSource();
        var said = Small("");
        ISheet s = null!;
        var go = Btn("Save…", Kind.Accent).Id("save-chat");
        go.Does(async () =>
        {
            var chat = chats.First(c => c.Key == key);
            said.Text = "Reading it…";
            List<Entry> all;
            try { all = await ChatSave.All(Here.Api, chat, n => said.Text = $"{n:N0} messages…", stop.Token); } catch (OperationCanceledException) { return; } finally { said.Text = ""; }
            if (stop.IsCancellationRequested) return;
            var d = new Microsoft.Win32.SaveFileDialog { FileName = ChatSave.Name(chat.Name) + "." + kind, DefaultExt = kind, Filter = kind == "txt" ? "Text|*.txt" : "JSON|*.json" };
            if (d.ShowDialog(Here.Shell) != true) return;
            var me = Here.Repo.Me?.Account?.Name ?? "You";
            await File.WriteAllTextAsync(d.FileName, kind == "txt" ? ChatSave.Text(all, chat.Name, me) : ChatSave.Json(all, chat.Name, me));
            s.Close();
            Say.Line($"Saved {chat.Name}.", "Show", () => Talk.ChatFiles.Reveal(d.FileName));
        });
        s = Here.Shell.Sheet("Save a chat as a file", Col(14,
            Row(8, Text("Chat", 14.5).Grow(), Choice([.. chats.Select(c => (c.Key, c.Name))], key, v => key = v).Called("Chat").AtMost(260)),
            Row(8, Text("As", 14.5).Grow(), Choice([("txt", "Text to read"), ("json", "JSON")], kind, v => kind = v).Called("As")),
            Small("Photos and files are named in it, not saved with it."),
            Row(8, said.Grow(), Btn("Cancel", Kind.Second, null, () => s.Close()), go)), 440, stop.Cancel);
    }
}

public sealed class SiliconsPart : RowsPart
{
    private string _drawn = "";
    public SiliconsPart() : base("Your silicons")
    {
        While(Here.Repo, x => x.RailChanged += Draw, x => x.RailChanged -= Draw);
        Draw();
    }

    private void Draw()
    {
        var all = Here.Repo.Items.Where(i => i is { IsSilicon: true, Role: "custodian", Handle: not null }).ToList();
        var sign = string.Join('|', all.Select(i => $"{i.Key}{i.Name}{i.State}{i.Unfinished}{i.Pfp}"));
        if (sign == _drawn && Body.Child is not null) return;
        _drawn = sign;
        Body.Swap(Col(0, all.Count == 0 ? Empty("sparkle", "No silicons yet", "An AI of your own, with a name and a place to work.")
                : Card([.. all.Select(i => (UIElement)ListRow(i.Name, i.Unfinished ? "Not finished. Press to go on." : string.Join(" · ", new[] { Talk.ChatView.StateOf(i.State)?.Item1, i.AccountId }.OfType<string>()), null, new Avatar(i.Who, 34), null, () => Here.Shell.Go(i.Unfinished ? "new/" + i.Handle : "silicon/" + i.Handle)).Id("silicon:" + i.Handle))]).Pad(0, 14, 0, 0),
            Mark("new", Btn("New silicon", Kind.Second, "plus", () => Here.Shell.Go("new")).Left()).Left().Pad(0, 14, 0, 0)));
    }
}

public sealed class WidgetsPart : RowsPart
{
    private string _drawn = "";
    public WidgetsPart() : base("Widgets")
    {
        While(Here.Pc, x => x.Changed += Draw, x => x.Changed -= Draw);
        Draw();
    }

    private void Draw()
    {
        var sign = Here.Pc.State["widgets"].ToString();
        if (sign == _drawn && Body.Child is not null) return;
        _drawn = sign;
        Body.Child = Col(14, Small("What silicons made for you to see at a glance. Keep one on the desktop, in the size you like.").Pad(4, 14, 0, 0), WidgetPage.List());
    }
}

/// <summary>Who they are here, which Beetle this is, and which of their Silicon apps it opens.</summary>
public sealed class AccountPart : RowsPart
{
    private readonly Border _apps = new();
    private J _access = J.Null;

    public AccountPart() : base("Account")
    {
        var me = Here.Repo.Me;
        Body.Child = Col(0,
            Card(ListRow(me?.Account?.Name ?? "", me?.Account?.Id, null, new Avatar(me?.Account?.Who ?? new Who("", ""), 44))).Pad(0, 14, 0, 0),
            Section("Your Silicon apps"), Mark("apps", _apps),
            Section("This Beetle"),
            Card(ListRow(new Uri(Here.Api.Base).Authority, me?.Member == true ? "You are a member: you can make silicons here." : "You are a guest here.", "globe-simple")),
            Mark("out", Card(ListRow(Here.Accounts.Several ? "Sign out of this account" : "Sign out", "Messages you haven’t sent and drafts on this PC go. What silicons may do here ends.", "sign-out", null, null, SettingsPage.SignOut, true).Id("sign-out"),
                Here.Accounts.Several ? ListRow("Sign out of all", "Every account on this PC.", "sign-out", null, null, SettingsPage.SignOutAll, true).Id("sign-out-all") : null)).Pad(0, 22, 0, 0));
        While(() => SigningIn.Renewed += Again, () => SigningIn.Renewed -= Again);
        Apps();
        ReadAccess();
    }

    private void Again(Hub _) => ReadAccess();
    private void ReadAccess() => Here.Do(async () => { try { _access = await Here.Api.Get("/api/access"); Here.Hub.Access.Take(_access); } catch (ApiError e) when (e.Status == 404) { _access = J.Obj(("missing", true)); } catch (ApiError) { _access = J.Obj(("away", true)); } Apps(); });

    private void Apps()
    {
        if (_access.IsNull) { _apps.Child = new Dots { Margin = new(14) }; return; }
        if (_access.B("missing")) { _apps.Child = Small("Your Beetle can’t say yet which of your apps it may open.").Pad(6); return; }
        if (_access.B("away")) { _apps.Child = Row(10, Small("Can’t be read now."), Btn("Try again", Kind.Second, null, ReadAccess)).Left(); return; }
        // Present's links are the browser's, as any other: there is nothing here to open them with.
        var apps = _access["apps"].Fields.Where(a => a.Key != "present").ToList();
        var ask = apps.Any(a => a.Value.S("state") == "not_asked");
        // Four different things, and they look it: ready, not asked yet, refused, and out of reach.
        _apps.Child = Col(8, Card([.. apps.Select(a =>
            {
                var (words, ink, ground) = a.Value.S("state") switch { "allowed" => ("Connected", Skin.Good, Skin.GoodSoft), "not_asked" => ("Not asked yet", Skin.AccentStrong, Skin.AccentSoft), "denied" => ("You said no", Skin.Second, Skin.Muted), _ => ("Doesn’t answer now", Skin.Warn, Skin.WarnSoft) };
                return (UIElement)ListRow(a.Value.Said("name") ?? a.Key, a.Value.S("state") == "denied" ? "Its links open its own website." : null, a.Key switch { "briefcase" => "briefcase", "write" => "note-pencil", "calc" => "table", "ring" => "phone", _ => "chat-circle" }, null, Badge(words, ink, ground), a.Key == "briefcase" && a.Value.S("state") == "allowed" ? Talk.Opening.Briefcase : null);
            })]),
            ask ? Row(10, Small("Sign in again once, and Beetle can open these too. Your drafts stay.").Grow(), Btn("Sign in again", Kind.Primary, null, () => SigningIn.Again(Here.Hub))) : null);
    }
}

/// <summary>Every device of theirs. The phones are chosen for here too; what reaches into a computer is allowed on that computer alone, and only taken back here.</summary>
public sealed class DevicesPart : RowsPart
{
    private readonly string? _id;
    private string _drawn = "";

    public DevicesPart(string? id) : base("Devices")
    {
        _id = id is { Length: > 0 } ? id : null;
        While(Here.Pc, x => x.Changed += Draw, x => x.Changed -= Draw);
        Draw();
        _ = Here.Pc.Reread();
    }

    private static string IconOf(J d) => d.B("computer") ? d.S("platform") == "windows" ? "desktop" : "laptop" : d.S("kind").Contains("pad", StringComparison.OrdinalIgnoreCase) || d.S("kind").Contains("tablet", StringComparison.OrdinalIgnoreCase) ? "device-tablet" : "device-mobile";
    private static string NameOf(J d) => d.Said("name") ?? d.Said("kind") ?? d.S("model");

    /// <summary>Who may use something there, in a few words.</summary>
    private static string Say_(J d)
    {
        var seen = d.B("online") ? "Awake" : (d.Said("seen_at") ?? d.Said("last_seen")) is { } at ? $"Last seen {When.Ago(at)}" : null;
        var may = Here.Pc.Silicons.Where(s => d["choices"][s.S("handle")].Fields.Any(c => c.Value.Text is "always" or "ask" or "folders")).Select(s => new Who(s).Label).ToList();
        return string.Join(" · ", new[] { seen, d.B("off") ? "Off for every silicon" : may.Count == 0 ? "No silicon may use it" : may.Count > 3 ? $"{may[0]}, {may[1]} and {may.Count - 2} more" : Words.Listed(may) }.OfType<string>());
    }

    private void Draw()
    {
        var s = Here.Pc.State;
        var sign = $"{s["devices"]}{s["silicons"]}";
        if (sign == _drawn && Body.Child is not null) return;
        _drawn = sign;
        var all = s["devices"].Items;
        if (_id is not null) { Body.Swap(all.FirstOrDefault(d => d.S("id") == _id) is { } one ? One(one) : Empty("devices", "It isn’t here any more", "Beetle doesn’t know this device now.")); return; }
        FrameworkElement? Group(string name, IEnumerable<J> these, Func<J, string> to) => these.ToList() is not { Count: > 0 } l ? null : Col(0, Section(name), Card([.. l.Select(d => (UIElement)ListRow(NameOf(d), Say_(d), IconOf(d), null, null, () => Here.Shell.Go(to(d))).Id("device:" + d.S("id")))]));
        Body.Swap(Col(0, all.Count == 0 ? Empty("devices", "No devices yet", "Beetle doesn’t know this PC or a phone of yours yet.") : null,
            Group("This PC", all.Where(d => d.B("this")), _ => "pc"), Group("Your other devices", all.Where(d => !d.B("this")), d => "settings/devices/" + d.S("id")),
            Btn("Add a device", Kind.Second, "plus", () => Here.Shell.Go("settings/updates")).Left().Pad(0, 14, 0, 0)));
    }

    private static FrameworkElement One(J d)
    {
        var (id, name, computer, off) = (d.S("id"), NameOf(d), d.B("computer"), d.B("off"));
        // A computer that was turned off comes on again only there.
        var stuck = off && computer;
        var c = Col(0, Card(ListRow(d.Said("kind") ?? name, stuck ? "No silicon can use anything on it. Turn it on again in Beetle there." : Say_(d), IconOf(d), null,
            Toggle(!off, on => Here.Do(async () => { try { await Here.Api.Put($"/api/phone/access/devices/{id.Enc()}", J.Obj(("on", on))); } finally { await Here.Pc.Reread(); } }), $"Silicons may use {name}").Id("device-on").With(t => t.IsEnabled = !stuck))).Pad(0, 14, 0, 0));
        if (off) return c;
        if (Here.Pc.Silicons.Count == 0) { c.Children.Add(Small("You have no silicons yet.").Pad(4, 18)); return c; }
        foreach (var cap in Here.Pc.State["all_caps"].Items.Where(x => x.S("mode") != "off" && d["caps"].Fields.Any(f => f.Key == x.S("id"))))
        {
            var part = cap.S("id");
            var there = computer && (cap.B("here_only") || part == "clipboard");
            c.Children.Add(Section(cap.S("label")));
            c.Children.Add(Card([.. Here.Pc.Silicons.Select(s =>
            {
                var (who, now) = (new Who(s), d["choices"][s.S("handle")][part].Text);
                (string, string)[] ways = there ? [("deny", "Deny")] : part == "notify" || !d.B("can_ask") ? [("always", "Always allow"), ("deny", "Deny")] : [("always", "Always allow"), ("ask", "Ask each time"), ("deny", "Deny")];
                var pick = Choice(ways, now, to => Here.Do(async () => { try { await Here.Api.Put($"/api/phone/access/silicons/{s.S("handle").Enc()}", J.Obj(("choices", J.Obj((part, to))), ("target", id))); } finally { await Here.Pc.Reread(); } }), now switch { "always" => "Always allow", "ask" => "Ask each time", "folders" => "Always in folders", "deny" => "Deny", _ => "Not chosen yet" });
                pick.IsEnabled = s["access"][part].Text != "no" && !(there && now == "deny");
                return (UIElement)ListRow(who.Label, null, null, new Avatar(who, 28), pick.Called($"{who.Label}, {cap.S("label")}"));
            })]));
            c.Children.Add(Under_(there ? $"{cap.S("about").TrimEnd('.')}. You can only allow this on {name} itself, so nobody else can do it from far away. Here you can deny it." : cap.S("about")));
        }
        return c;
    }
}

public sealed class HelpPart : RowsPart
{
    public HelpPart() : base("Help") => Body.Child = Col(0,
        Card(Mark("features", ListRow("Everything Beetle can do", "With what to say to your silicon for each", "sparkle", click: () => Web.Open(Here.Api.Base + "/all-features"))),
            Mark("docs", ListRow("How Beetle works", "For the curious, and for those who build on it", "book-open", click: () => Web.Open(Here.Api.Base + "/docs/")))).Pad(0, 14, 0, 0),
        Mark("shortcuts", Section("Keyboard shortcuts")), SettingsPage.Keys());
}
