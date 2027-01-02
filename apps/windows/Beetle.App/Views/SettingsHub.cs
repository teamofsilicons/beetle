using System.Windows.Automation;
using System.Windows.Media.Animation;

namespace Beetle.App.Views;

/// <summary>
/// Settings, over nearly the whole window: its parts on the left with a search that finds any one setting, the part that is
/// open on the right. The chat under it is not touched and stays as it was. What was Home, This PC and a silicon's own
/// settings are parts of it (Core/SettingsAt.cs says where each leads).
/// </summary>
public sealed class SettingsHub : Grid, IDisposable
{
    private readonly Action _close;
    private readonly Box _find = new() { Hint = "Search settings" };
    private readonly Border _list = new(), _in = new(), _crumbs = new();
    private readonly List<string> _before = [];
    private readonly IInputElement? _was = Keyboard.FocusedElement;
    private readonly Core.Computer.PcLink _pc = Here.Pc;

    /// <summary>Where it is: "general", "computer/terminals".</summary>
    public string At { get; private set; } = "";

    public SettingsHub(string at, Action close)
    {
        _close = close;
        Background = Skin.Dim;
        this.Called("Settings").Id("settings-hub");
        KeyboardNavigation.SetTabNavigation(this, KeyboardNavigationMode.Cycle);
        _find.Id("settings-find");
        _find.Changes(_ => List());
        _find.PreviewKeyDown += (_, e) =>
        {
            if (e.Key == Key.Enter && Found() is [var first, ..]) { e.Handled = true; Open(first); }
            else if (e.Key == Key.Down) { e.Handled = true; _list.MoveFocus(new TraversalRequest(FocusNavigationDirection.First)); }
        };
        var side = new Border { Width = 240, Child = Col(0, Search(_find, "/").Pad(8, 8, 8, 8), Scroll(_list.Pad(8, 0, 8, 12)).Grow()) };
        var inside = Row(0, side, Paper(Col(0, _crumbs, _in.Grow()), new(0, 8, 8, 8)).Id("settings-paper").Grow());
        // What is in it has a ground of its own: without this its square corners cover the round ones.
        inside.SizeChanged += (_, e) => inside.Clip = new RectangleGeometry(new Rect(e.NewSize), 11, 11);
        var panel = Round(inside, Skin.Canvas, 12, null, Skin.LineStrong);
        (panel.MaxWidth, panel.MaxHeight) = (1180, 900);
        panel.Margin = new(28, 24, 28, 24);
        SizeChanged += (_, _) => { var small = ActualWidth < 900; panel.Margin = small ? new(12) : new(28, 24, 28, 24); side.Width = small ? 204 : 240; };
        Children.Add(panel);
        MouseLeftButtonDown += (_, e) => { if (e.OriginalSource == this) _close(); };
        // (What came between being made and being on screen was heard by nobody.)
        Loaded += (_, _) => { Listen(false); Listen(true); Rights(); };
        Unloaded += (_, _) => Listen(false);
        Show(at.Length > 0 ? at : Here.Hub.Prefs["settings_at"].Text ?? "general");
        this.Later(() => { if (!IsKeyboardFocusWithin) _list.MoveFocus(new TraversalRequest(FocusNavigationDirection.First)); }, DispatcherPriority.Input);
    }

    private void Listen(bool on)
    {
        if (on) { _pc.Changed += Marks; Here.Updates.Changed += Marks; _hub.Repo.MeChanged += Rights; _hub.Trust.Changed += Marks; _hub.Measure.Changed += Marks; } else { _pc.Changed -= Marks; Here.Updates.Changed -= Marks; _hub.Repo.MeChanged -= Rights; _hub.Trust.Changed -= Marks; _hub.Measure.Changed -= Marks; }
    }
    private readonly Hub _hub = Here.Hub;
    private (string?, string?, Can?, bool) _may = May;
    private bool _offered = Here.Repo.Me?.Offered == true;
    private static (string?, string?, Can?, bool) May => (Here.Repo.Me?.Org?.Name, Here.Repo.Me?.Org?.Role, Here.Repo.Me?.Can, Here.Repo.Me?.Terms == true);
    /// <summary>They may do something else in their organization now: other parts are theirs, and the one that is open shows other things.</summary>
    private void Rights()
    {
        // Ownership was offered, or isn't any more: its page comes or goes in the list, and the one that is open stays as it is.
        if (_offered != (_hub.Repo.Me?.Offered == true)) { _offered = !_offered; List(); }
        if (_may == May) return;
        _may = May;
        List();
        Crumbs();
        if (SettingsAt.Section(At).Id.StartsWith("org", StringComparison.Ordinal)) Anew();
    }
    private void Anew() { (_in.Child as IDisposable)?.Dispose(); _in.Child = Make_(At); }
    // What waits in a part shows beside its name; while they search there is nothing to mark.
    private void Marks() { if (_find.Text.Trim().Length == 0 && !_list.IsKeyboardFocusWithin) List(); }

    public void Dispose()
    {
        Listen(false);
        // A name being typed is kept as the field is left.
        Keyboard.ClearFocus();
        (_in.Child as IDisposable)?.Dispose();
        _in.Child = null;
        // (The button that opened them may have been drawn again since.)
        if (_was is FrameworkElement { IsLoaded: false } gone && System.Windows.Automation.AutomationProperties.GetAutomationId(gone) is { Length: > 0 } id)
            Under(Here.Shell).OfType<FrameworkElement>().FirstOrDefault(e => System.Windows.Automation.AutomationProperties.GetAutomationId(e) == id)?.Focus();
        else (_was as UIElement)?.Focus();
    }

    // ---------- going about in it ----------

    public void Show(string at, string? row = null, bool back = false)
    {
        if (at.Length == 0) return;
        if (SettingsAt.Lands(at, Me) is var lands && lands != at) (at, row) = (lands, null);
        var section = SettingsAt.Section(at);
        if (at != At || _in.Child is null)
        {
            if (At.Length > 0 && !back) _before.Add(At);
            At = at;
            Here.Hub.Prefs["settings_at"] = section.Id;
            (_in.Child as IDisposable)?.Dispose();
            _in.Child = Make_(at);
        }
        if (_find.Text.Length > 0) _find.Text = ""; else List();
        Crumbs();
        if (row?.StartsWith("chat-", StringComparison.Ordinal) == true) (_in.Child as NotificationsPart)?.Every();
        if (row is not null) this.Later(() => Point(row), DispatcherPriority.ContextIdle);
    }

    /// <summary>Where one was before here; out of Settings at their start.</summary>
    public void Back() { if (_before.Count == 0) { _close(); return; } var to = _before[^1]; _before.RemoveAt(_before.Count - 1); Show(to, null, true); }

    public void Find() { _find.Focus(); _find.SelectAll(); }

    /// <summary>Esc empties the search first. What takes Esc for itself keeps it: the shortcut being chosen, and a terminal.</summary>
    public bool Escape()
    {
        if (Keyboard.FocusedElement is Box { IsReadOnly: true } || Above<Terminals>(Keyboard.FocusedElement as DependencyObject) is not null) return false;
        if (_find.Text.Length > 0) _find.Text = ""; else _close();
        return true;
    }

    /// <summary>Whether someone types now, so that "/" is a letter.</summary>
    public static bool Typing => Keyboard.FocusedElement is System.Windows.Controls.Primitives.TextBoxBase or PasswordBox || Above<Terminals>(Keyboard.FocusedElement as DependencyObject) is not null;

    private static Me? Me => Here.Repo.Me;

    private static FrameworkElement Make_(string at)
    {
        var p = at.Split('/', 3);
        var inside = p.ElementAtOrDefault(1);
        object made = !SettingsAt.Opens(at, Me) ? OrgView.Shut(OrgWords.Closed, "lock-simple") : p[0] switch
        {
            "org" => new OverviewPart(), "org-profile" => new ProfilePart(), "org-members" => inside is { Length: > 0 } who ? new PersonPart(who) : new MembersPart(), "org-teams" => inside is { Length: > 0 } team ? new TeamPart(team) : new TeamsPart(),
            "org-invites" => new LettingInPart(), "org-silicons" => new OrgSiliconsPart(), "org-home" => new RightsPart(), "org-guests" => new GuestsPart(), "org-activity" => new ActivityPart(inside.OrNull()), "org-security" => new SecurityPart(), "org-owners" => new OwnersPart(), "org-leave" => new LeavePart(),
            "privacy" => Me?.Org is null ? new CountRows().Pad(0, 14, 0, 0) : new OwnPart(),
            "blocked" => new BlockedPart(), "your-data" => new DataView(), "rules" => new RulesPart(),
            "notifications" => new NotificationsPart(), "calls" => new CallsPart(), "storage" => new StoragePart(), "home" => new HomePage(inside), "silicons" => inside is { Length: > 0 } h ? new SiliconPage(h, p.ElementAtOrDefault(2)) : new SiliconsPart(),
            "widgets" => new WidgetsPart(), "computer" => new PcPage(inside), "account" => new AccountPart(), "devices" => new DevicesPart(inside), "updates" => new UpdatesPart(), "help" => new HelpPart(), _ => new GeneralPart(),
        };
        return made is Page_ page ? page.InSettings() : new PlainPart((UIElement)made).InSettings();
    }

    /// <summary>What is open may have its name now.</summary>
    public void Named() { if (_named.Length == 0 && At.Contains('/')) Crumbs(); }
    private string _named = "";

    private void Crumbs()
    {
        var (section, p) = (SettingsAt.Section(At), At.Split('/'));
        var inside = p.ElementAtOrDefault(1) is not { Length: > 0 } x ? null : section.Id switch
        {
            "silicons" => Here.Repo.Silicon(x)?.Name ?? x, "org-members" or "org-activity" => _hub.Org.PersonCalled(x) ?? "", "org-teams" => _hub.Org.TeamCalled(x) ?? "", "devices" => Here.Pc.State["devices"].Items.FirstOrDefault(d => d.S("id") == x)?.Said("name"), _ => null,
        };
        var row = Row(6, _before.Count > 0 ? IconBtn("caret-left", "Back", Back, 30, Skin.Second).Id("settings-back") : null, Small("Settings", Skin.Soft, false), Icon("caret-right", 11, Skin.Faint));
        // What opens inside another part has that one before it: a silicon the organization's silicons, its Home who may see it.
        var over = SettingsAt.Section(SettingsAt.Marked(At, Me));
        if (inside is null && over.Id != section.Id) inside = section.Id == "home" && Me?.Org is { } org ? $"{org.Name}’s Home" : section.Label;
        if (inside is null) row.Children.Add(Text(section.Label, 14, null, FontWeights.Medium, false).Grow());
        else
        {
            row.Children.Add(Tap(Small(over.Label, Skin.Soft, false).Pad(3, 2), () => Show(over.Id), 6).Called(over.Label).Id("settings-over"));
            row.Children.Add(Icon("caret-right", 11, Skin.Faint));
            row.Children.Add(Text(inside, 14, null, FontWeights.Medium, false).Grow());
        }
        _named = inside ?? "";
        if (inside is null && Usual.Of(section.Id) is { } usual) row.Children.Add(Btn("Restore defaults", Kind.Quiet, "arrow-counter-clockwise", () => Here.Do(async () =>
        {
            if (!await Here.Shell.Confirm("Restore the defaults?", usual.Words, "Restore", false)) return;
            usual.Go();
            Anew();
        })).With(b => b.MinHeight = 30).Id("settings-defaults"));
        row.Children.Add(IconBtn("x", "Close (Esc)", _close, 32, Skin.Second).Id("settings-close"));
        _crumbs.Child = new Border { Height = 52, BorderBrush = Skin.Line, BorderThickness = new(0, 0, 0, 1), Child = row.Pad(18, 0, 10, 0) };
    }

    /// <summary>Brings the setting that was looked for into sight, and lights it for a moment.</summary>
    private void Point(string row)
    {
        UpdateLayout();
        if (Under(_in).OfType<FrameworkElement>().FirstOrDefault(e => AutomationProperties.GetAutomationId(e) == "set-" + row) is not { } e) return;
        e.BringIntoView();
        if (e is not Border b) return;
        var light = new SolidColorBrush(Skin.AccentSoft.Color);
        b.Background = light;
        light.BeginAnimation(SolidColorBrush.ColorProperty, new ColorAnimation(Skin.Clear.Color, TimeSpan.FromMilliseconds(700)) { BeginTime = TimeSpan.FromMilliseconds(1300) });
    }

    // ---------- the parts, or what was found ----------

    private List<SettingThing> Found() => _find.Text.Trim().Length == 0 ? [] : SettingsFind.Find(_find.Text, SettingsThings.All().Where(t => SettingsAt.Opens(t.At, Me)));
    private void Open(SettingThing t) => Show(t.At, t.Row);

    private void List()
    {
        var c = Col(1);
        if (_find.Text.Trim().Length > 0)
        {
            var found = Found();
            if (found.Count == 0) c.Children.Add(Small("No setting by those words.").Pad(8, 10));
            foreach (var t in found) c.Children.Add(Tap(Row(9, Icon(t.Section.Icon, 16, Skin.Second), Col(0, Text(t.Title, 13.5, null, null, false), Tiny(t.Section.Label)).Grow()).Pad(8, 6), () => Open(t), 9).Called($"{t.Title}, {t.Section.Label}").Id("found"));
            _list.Child = c;
            return;
        }
        var (now, group) = (SettingsAt.Marked(At, Me), "");
        var asks = Here.Pc.Requests.Count + Here.Pc.Permits.Count + Here.Pc.Runner.Waiting.Count;
        foreach (var s in SettingsAt.For(Me).Where(s => SettingsAt.Under(s.Id, Me) is null && !(s.Id == "privacy" && SettingsThings.NoPrivacy)))
        {
            if (s.Group != group) { group = s.Group; c.Children.Add(Text(group, 12, Skin.Soft, FontWeights.Medium, false).Pad(8, 14, 0, 4)); }
            var news = s.Id == "rules" ? _hub.Trust.News : 0;
            UIElement? mark = news > 0 ? Badge($"{news}", Skin.White, Skin.Accent) : s.Id == "computer" && asks > 0 ? Badge($"{asks}", Skin.White, Skin.Accent) : s.Id is "home" or "org-home" && FootPanel.Trouble is not null ? Icon("warning-circle", 15, Skin.Warn) : s.Id == "updates" && Here.Updates.Ready is not null ? Round(null, Skin.Accent, 4).Wide(7).Tall(7).At(v: VerticalAlignment.Center) : null;
            var on = s.Id == now;
            var b = Tap(Row(9, Icon(s.Icon, 17, on ? Skin.Ink : Skin.Second), Text(s.Label, 14, on ? Skin.Ink : Skin.Second, FontWeights.Medium, false).Grow(), mark).Pad(8, 7), () => Show(s.Id), 8).Called(s.Label).Id("section-" + s.Id);
            if (on) b.Background = b.Hover = Skin.Pressed; else b.Hover = Skin.Over;
            c.Children.Add(b);
        }
        _list.Swap(c);
    }
}

/// <summary>Something that is no page of its own, as one.</summary>
public sealed class PlainPart : Page_
{
    public PlainPart(UIElement what) : base("", 680) { Body.Child = what; While(() => { }, () => (what as IDisposable)?.Dispose()); }
}

/// <summary>What a part of Settings goes back to.</summary>
public static class Usual
{
    private static void Forget(params string[] keys) { foreach (var k in keys) Here.Hub.Prefs[k] = J.Null; }

    public static (string Words, Action Go)? Of(string section) => section switch
    {
        "general" => ("The size of words, what starts with Windows and the shortcut go back to how they came.", () => { Forget("chat_size", "awake", "hotkey"); Sys.Startup.On = false; Sys.ExplorerMenu.On = false; Sys.HotKey.Set(null); Sys.Awake.Look(); Here.Shell.Again(); }),
        "notifications" => ("What this PC shows and plays goes back to how it came. Chats you turned off stay off.", () => Forget("notify", "notify_words", "notify_sound", "still")),
        _ => null,
    };
}

/// <summary>All there is in Settings now, for the search, with what is there only for some: their silicons, their chats, their accounts.</summary>
public static class SettingsThings
{
    /// <summary>There would be nothing on that page: nobody runs their account, and this Beetle counts nothing.</summary>
    public static bool NoPrivacy => Here.Repo.Me?.Org is null && !Here.Hub.Measure.Rows;

    public static IEnumerable<SettingThing> All()
    {
        var me = Here.Repo.Me;
        foreach (var s in SettingsAt.For(me).Where(s => s.Id != "privacy" || !NoPrivacy)) yield return new(s.Label, s.Id, "", s.Words);
        foreach (var t in SettingsFind.OfOrg(me)) yield return t;
        yield return new("Text size", "general", "Of the words in your chats", "font bigger smaller zoom letters", "text");
        yield return new("Celebrations", "general", "New Year, festivals and national days", "festivals holidays party decorations off", "celebrations");
        yield return new("Celebrate my birthday", "general", "", "born birth day month cake festive", "birthday");
        yield return new("Open Beetle when Windows starts", "general", "", "login launch startup boot", "startup");
        yield return new("Keep the PC awake while a silicon works on it", "general", "", "sleep power", "awake");
        yield return new("Bring Beetle up from anywhere", "general", "A shortcut that opens Beetle", "hotkey global shortcut keys quick", "hotkey");
        yield return new("“Send with Beetle” in File Explorer", "general", "", "right click menu share files", "explorer");
        yield return new("Notify me", "notifications", "", "alerts banners messages show", "notify");
        yield return new("Show what they say", "notifications", "", "preview message text privacy", "words");
        yield return new("Sounds", "notifications", "", "noise ping mute silent", "sound");
        yield return new("Quiet hours", "notifications", "", "do not disturb night sleep schedule silence", "still");
        if (LoudPart.Belongs)
        {
            yield return new($"Mute {LoudPart.NameOf(Here.Hub)}", "notifications", "On all your devices", "silence do not disturb dnd snooze off account", "loud");
            yield return new($"Quiet hours of {LoudPart.NameOf(Here.Hub)}", "notifications", "On all your devices", "night weekend days schedule do not disturb dnd account", "loud");
        }
        yield return new("Keep my phone quiet while I’m at a computer", "notifications", "", "quiet phone mobile", "phone");
        yield return new("Ring on this PC", "calls", "", "ringtone sound incoming call", "rings");
        yield return new("Camera and microphone", "calls", "", "permission video webcam sound", "camera");
        yield return new("Calls are recorded and written down", "calls", "", "consent transcript transcribed record notice", "recording");
        yield return new("Pictures and files on this PC", "storage", "", "space cache disk free up clear", "kept");
        yield return new("Save a chat as a file", "storage", "Every message in it, to read or to keep", "export download backup transcript history text json", "save");
        yield return new("AI accounts", "home", "What your silicons think with", "claude chatgpt openai anthropic connect sign in subscription api key");
        yield return new("Usage", "home", "What is left of each account, and when it starts over", "limits quota tokens left reset");
        yield return new("Which model does what", "home/models", "For each kind of work, the models your Home tries", "routing advanced opus gpt");
        if (me?.Org is null) yield return new("New silicon", "silicons", "", "create make add", "new");
        yield return new("Silicons may use this PC", "computer", "Every silicon, every part of this PC", "stop disable turn everything off kill switch", "off");
        yield return new("Who may do what", "computer", "Each silicon and each part of this PC", "permissions allow deny terminal files screen control clipboard apps automation", "table");
        yield return new("Rules, secrets and answering from my phone", "computer/advanced", "", "variables environment tokens keys alarms timers");
        yield return new("What happened here", "computer/activity", "Every command and terminal", "log activity history running now");
        yield return new("Terminals", "computer/terminals", "Live, and stopped from here", "commands shell powershell running stop");
        if (me?.Terms == true)
        {
            yield return new("A copy of what’s yours", "your-data", "Your chats, calls, silicons and settings, as a file", "export download backup data");
            yield return new("Delete my Beetle account", "your-data", "", "remove close leave erase");
        }
        yield return new("Your Silicon apps", "account", "", "briefcase write calc connect access", "apps");
        yield return new("Sign out", "account", "", "log out leave", "out");
        yield return new("Keyboard shortcuts", "help", "", "hotkeys keys", "shortcuts");
        yield return new("Everything Beetle can do", "help", "", "features guide how to", "features");
        yield return new("How Beetle works", "help", "", "docs documentation manual", "docs");
        foreach (var i in Here.Repo.Items.Where(i => i is { IsSilicon: true, Role: "custodian", Unfinished: false }))
            foreach (var (tab, title, words) in new[] { ("general", "General", "name photo about pause restart remove"), ("apps", "Apps", "email calendar tools connect"), Here.Repo.Silicon(i.Handle ?? "")?.OrgId is null ? ("share", "Share", "people invite who may talk") : ("who", "Who can use it", "people teams guests invite share everyone"), ("models", "Models", "minds opus gpt thinks"), ("prompts", "Prompts", "dna genes memory"), ("logs", "Logs", "errors output") })
                yield return new($"{i.Name}: {title}", $"silicons/{i.Handle}/{tab}", "", $"{words} {i.Handle}");
        foreach (var d in Here.Pc.State["devices"].Items.Where(d => !d.B("this"))) yield return new(d.Said("name") ?? d.S("kind"), "devices/" + d.S("id"), "", "device " + d.S("kind"));
        foreach (var i in Here.Repo.Items.Where(i => !i.Unfinished)) yield return new(i.Name, "notifications", "Whether it notifies you", "mute", "chat-" + i.Key);
    }
}
