using Beetle.App.Sys;

namespace Beetle.App.Views;

/// <summary>Beetle itself on this PC. What most people never need is under Advanced.</summary>
public sealed class SettingsPage : Page_
{
    private readonly Border _apps = new();
    private J _access = J.Null;

    public SettingsPage() : base("Settings", 600)
    {
        Draw();
        While(() => Here.Updates.Changed += Draw, () => Here.Updates.Changed -= Draw);
        While(() => Here.Pc.Changed += Phone, () => Here.Pc.Changed -= Phone);
        While(() => SignInPage.SignedAgain += ReadAccess, () => SignInPage.SignedAgain -= ReadAccess);
        ReadAccess();
        // It may have been changed on another device.
        _ = Here.Pc.Reread();
    }

    // ---------- the phone, while they are at a computer ----------

    private readonly Border _phone = new();
    private Switch? _waits;
    private bool _changing;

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
        }, "Quiet my phone while I’m at a computer").Id("quiet-phone");
        _phone.Child = Card(ListRow("Quiet my phone while I’m at a computer", "Your phone stays quiet while you’re at a computer. What you haven’t read reaches it when you leave.", "device-mobile", null, _waits)).Pad(0, 10, 0, 0);
    }

    private static FrameworkElement Pref(string key, bool usual, string title, string? about, string icon, Action<bool>? also = null) =>
        ListRow(title, about, icon, null, Toggle(Here.Hub.Prefs.On(key, usual), on => { Here.Hub.Prefs[key] = on; also?.Invoke(on); }, title).Id("pref-" + key));

    private void Draw()
    {
        var me = Here.Repo.Me?.Account;
        var u = Here.Updates;
        Body.Child = Col(0,
            Card(ListRow(me?.Name ?? "", me?.Id, null, new Avatar(me?.Who ?? new Who("", ""), 40), Btn("Sign out", Kind.Second, null, SignOut).Id("sign-out"))),
            Section("Notifications"),
            Card(Pref("notify", true, "Show new messages", null, "bell"), Pref("notify_words", true, "Show what they say", "Off: only who wrote.", "text-aa"), Pref("notify_sound", true, "Play a sound", null, "speaker-high"),
                ListRow("Windows’ own settings for Beetle", null, "arrow-square-out", click: () => Settings_.Open("ms-settings:notifications"))), _phone,
            Section("On this PC"),
            Card(ListRow("Open Beetle when Windows starts", "It starts small, in the taskbar.", "power", null, Toggle(Startup.On, on => Startup.On = on, "Open Beetle when Windows starts")),
                ListRow("Keep the PC awake while a silicon works on it", null, "coffee", null, Toggle(Here.Hub.Prefs.On("awake", true), on => { Here.Hub.Prefs["awake"] = on; Awake.Look(); }, "Keep awake")),
                ListRow("Widgets on the desktop", "What silicons made for you to see at a glance.", "layout", click: WidgetPage.Open),
                ListRow("What silicons may do here", null, "desktop", click: () => Here.Shell.Go("pc"))),
            Section("Your Silicon apps"), _apps,
            More("Advanced", Advanced),
            Row(10, Small($"Beetle {Here.Version}").Grow(), u.Ready is not null ? Small("A newer one is ready, above.") : Btn("Look for updates", Kind.Quiet).Does(async () => { await u.Look(true); if (u.Ready is null) Say.Line(u.Problem ?? "This is the newest one."); })).Pad(4, 26, 0, 0));
        Apps();
        Phone();
    }

    private FrameworkElement Advanced()
    {
        var keys = new Border();
        void Shortcut()
        {
            var had = Here.Hub.Prefs["hotkey"].Text;
            var box = new Box { Text = had ?? "", Hint = "Press the keys", IsReadOnly = true, Width = 170 };
            box.PreviewKeyDown += (_, e) =>
            {
                e.Handled = true;
                var k = e.Key == Key.System ? e.SystemKey : e.Key;
                if (k is Key.Back or Key.Delete or Key.Escape) { Here.Hub.Prefs["hotkey"] = J.Null; HotKey.Set(null); Shortcut(); return; }
                if (k is Key.LeftCtrl or Key.RightCtrl or Key.LeftAlt or Key.RightAlt or Key.LeftShift or Key.RightShift or Key.LWin or Key.RWin or Key.Tab || Keyboard.Modifiers is ModifierKeys.None or ModifierKeys.Shift) return;
                var words = HotKey.Say(Keyboard.Modifiers, k);
                if (!HotKey.Set(words)) { Say.Line("Another app has that one."); HotKey.Set(had); return; }
                Here.Hub.Prefs["hotkey"] = words;
                box.Text = words;
            };
            keys.Child = ListRow("Bring Beetle up from anywhere", "Press the keys you want. Delete takes them away.", "keyboard", null, box);
        }
        Shortcut();
        return Col(0, Card(keys, ListRow("“Send with Beetle” in File Explorer", "In a file’s right-click menu.", "folder-open", null, Toggle(ExplorerMenu.On, on => ExplorerMenu.On = on, "Send with Beetle")),
                ListRow("Keyboard shortcuts", null, "keyboard", click: ShowKeys),
                Here.Calls.Notice.Agreed || Here.Calls.Notice.Before ? ListRow("Ask about call recording again", null, "record", click: () => { Here.Calls.Notice.AskAgain(); Say.Line("You’ll be asked before the next call."); }) : null,
                ListRow("Free up space", $"{Words.Bytes(Size(Here.Hub.Places.Cache))} of pictures and files kept for later", "broom", click: () => { Clear(Here.Hub.Places.Cache); Say.Line("Done."); Draw(); }),
                ListRow("Which Beetle", new Uri(Endpoints.Page(Here.Api.Base)).Authority, "globe-simple")));
    }

    private static long Size(string folder) { try { return new DirectoryInfo(folder).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length); } catch (IOException) { return 0; } catch (UnauthorizedAccessException) { return 0; } }
    private static void Clear(string folder) { foreach (var f in Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories)) try { File.Delete(f); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }

    // ---------- Briefcase, Write and the others ----------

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
            ask ? Row(10, Small("Sign in again once, and Beetle can open these too. Your drafts stay.").Grow(), Btn("Sign in again", Kind.Primary, null, SignInPage.Again)) : null);
    }

    // ---------- out, and the keys ----------

    public static async void SignOut()
    {
        if (!await Here.Shell.Confirm("Sign out?", "Messages you haven’t sent and drafts on this PC go. What silicons may do here ends.", "Sign out", true)) return;
        await App.SignOut();
    }

    public static void ShowKeys()
    {
        (string, string)[] keys = [("Ctrl K", "Search"), ("Ctrl N", "New chat"), ("Ctrl Shift N", "New silicon"), ("Alt ↑  Alt ↓", "Previous or next chat"), ("Ctrl 1 … 9", "One of the first nine chats"), ("Ctrl F", "Search this chat"), ("Ctrl I", "About this chat"),
            ("Enter", "Send"), ("Shift Enter", "New line"), ("↑ in an empty message", "Edit your last one"), ("/", "Everything a chat can do"), ("@", "Name someone"), ("Ctrl Shift H", "Home"), ("Ctrl ,", "Settings"), ("Ctrl W", "Close the chat"), ("Ctrl Shift .", "Stop everything on this PC"), ("Esc", "Close, or go back")];
        Here.Shell.Sheet("Keyboard shortcuts", Card([.. keys.Select(k => (UIElement)Row(12, Text(k.Item2, 14.5).Grow(), Badge(k.Item1)).Pad(14, 8))]), 440);
    }
}
