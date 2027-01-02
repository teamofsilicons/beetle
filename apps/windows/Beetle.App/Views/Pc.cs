using Beetle.App.Sys;
using Beetle.Core.Computer;

namespace Beetle.App.Views;

/// <summary>What silicons may do on this PC, what they do now, and what they did. Nothing happens here that they did not choose.</summary>
public sealed class PcPage : Page_
{
    private readonly Border _tabs = new(), _in = new();
    private string _tab, _drawn = "";
    private string? _open;
    private bool _deep;
    // The account's it was opened in.
    private static PcLink Pc => Here.Pc;

    public PcPage(string? tab) : base("This PC", 760)
    {
        _tab = tab is "activity" or "terminals" ? tab : "";
        _deep = tab == "advanced";
        if (tab?.StartsWith("si:", StringComparison.Ordinal) == true) _open = tab;
        Body.Child = Col(0, _tabs, _in);
        var pc = Pc;
        While(() => { pc.Changed += Draw; pc.Log.Changed += Logged; }, () => { pc.Changed -= Draw; pc.Log.Changed -= Logged; });
        Draw();
        _ = Pc.Register(true);
    }

    private void Logged() => Dispatcher.BeginInvoke(() => { if (_tab == "activity") Draw(); });

    public override void Dispose() { base.Dispose(); (_in.Child as IDisposable)?.Dispose(); }

    private void Draw()
    {
        var run = Pc.Runner;
        var sign = _tab switch
        {
            "terminals" => "t",
            "activity" => "a" + string.Join('|', run.Items.Select(i => $"{i.Id}{i.Stage}{i.Held}")) + Pc.Log.Read(1).FirstOrDefault(),
            _ => string.Join('|', Pc.Available, Pc.May.Off, Pc.May.WasTampered, _open, Pc.State["silicons"], Pc.State["rules"], Pc.State["devices"].Items.Count, string.Join(',', Pc.Requests.Select(r => r.S("id"))), string.Join(',', run.Waiting.Select(w => w.Id)), string.Join(',', Pc.Permits.Select(p => p.S("id"))), string.Join(',', Pc.Silicons.SelectMany(s => Pc.Offers.Select(p => Pc.ChoiceOf(new Who(s), p)))), string.Join(',', Pc.May.All().SelectMany(a => a.Parts.Select(p => $"{a.Silicon.Id}{p.Key}{p.Value.Json}")))),
        };
        var asks = Pc.Requests.Count + Pc.Permits.Count + run.Waiting.Count;
        var row = Row(2);
        foreach (var (id, words, n) in new[] { ("", "Silicons", asks), ("activity", "Activity", run.Running.Count), ("terminals", "Terminals", 0) })
            row.Children.Add(Btn(n > 0 ? $"{words} {n}" : words, Kind.Quiet, null, () => { _tab = id; _drawn = ""; Draw(); }).With(b => { b.MinHeight = 30; b.Padding = new(12, 0, 12, 0); if (id == _tab) b.Background = b.Hover = Skin.White; }).Id("pc-" + (id.Length == 0 ? "silicons" : id)));
        _tabs.Child = Round(row, Skin.Muted, 12, new(3)).Left().Pad(0, 0, 0, 18);
        if (sign == _drawn) return;
        _drawn = sign;
        if (_tab != "terminals") (_in.Child as IDisposable)?.Dispose();
        _in.Child = _tab switch { "activity" => Activity(), "terminals" => new Terminals(), _ => Who_() };
    }

    // ---------- who may do what ----------

    private FrameworkElement Who_()
    {
        var c = Col(0);
        if (Pc.May.WasTampered) c.Children.Add(Note("Who may use this PC was changed from outside Beetle, so all that you had chosen is gone. Silicons ask you again.", true));
        if (Elevation.On) c.Children.Add(Note("Beetle runs as administrator now, so nothing a silicon asks for runs. Close it and open it the usual way.", true));
        foreach (var w in Pc.Runner.Waiting) c.Children.Add(AskCard.Job(w).Pad(0, 0, 0, 12));
        foreach (var p in Pc.Permits) c.Children.Add(AskCard.Permit(p).Pad(0, 0, 0, 12));
        foreach (var r in Pc.Requests) c.Children.Add(AskCard.Request(r).Pad(0, 0, 0, 12));
        c.Children.Add(Found("off", Card(ListRow("Silicons may use this PC", Pc.May.Off ? "Off. Nobody does anything here, whatever is chosen below." : "As you choose below, for each silicon. What you have not chosen yet asks you the first time.", "desktop", null, new Switch { Sure = true, IsChecked = !Pc.May.Off, VerticalAlignment = VerticalAlignment.Center }.Called("Silicons may use this PC").Id("pc-on").With(s => s.Click += (_, _) => Here.Do(() => Pc.SetOff(s.IsChecked != true)))))));
        if (Pc.Available == false) { c.Children.Add(Note("Your Beetle can’t send work to a PC yet.").Pad(0, 12, 0, 0)); return c; }
        var all = Pc.Silicons.Select(s => new Who(s)).ToList();
        foreach (var s in Here.Repo.Items.Where(i => i.IsSilicon && !i.Unfinished && i.AccountId is not null)) if (all.All(a => a.Id != s.AccountId)) all.Add(s.Who);
        if (all.Count == 0) { c.Children.Add(Empty("sparkle", "No silicons yet", "Make one, and it can work here too.", Btn("New silicon", Kind.Primary, null, () => Here.Shell.Go("new")))); return c; }
        c.Children.Add(Section("Who may do what"));
        c.Children.Add(Found("table", Table(all)));
        c.Children.Add(Section("Your silicons"));
        c.Children.Add(Card([.. all.Select(One)]));
        c.Children.Add(More("Advanced", Advanced, _deep, on => _deep = on));
        return c;
    }

    private UIElement One(Who w)
    {
        string? Of(string choice) => Pc.Offers.Where(p => Parts.Here.Contains(p) && Pc.ChoiceOf(w, p) == choice).Select(Parts.Name).ToList() is { Count: > 0 } l ? $"{Choices.Words(choice)}: {Words.Listed(l)}" : null;
        var says = string.Join(" · ", new[] { Of(Choices.Always), Of(Choices.Folders), Of(Choices.Ask), Of(Choices.Deny) }.OfType<string>());
        var head = ListRow(w.Label, says.Length == 0 ? Choices.Words(null) : says, null, new Avatar(w, 36), Icon(_open == w.Id ? "caret-down" : "caret-right", 14, Skin.Faint), () => { _open = _open == w.Id ? null : w.Id; Draw(); }).Id("pc:" + w.Id);
        return _open != w.Id ? head : Col(0, head, Col(0, [.. Pc.Offers.Select(p => PartRow(w, p))]).Pad(48, 0, 0, 12));
    }

    /// <summary>A press on it opens what a silicon may do with one part of this PC. Gives back the way to folders, for the button under them.</summary>
    private static Func<Task> Chooses(Press b, Who w, string part)
    {
        var choice = Pc.ChoiceOf(w, part);
        var grant = Pc.May.Chosen(w, part);
        // A script is a whole PowerShell: it is asked about for as long as a terminal is.
        var still = part == Parts.Automation && Pc.May.For(w, Parts.Terminal)?.Level != Level.Always;
        async Task Set(Grant to)
        {
            if (to.Level == Level.Always && choice != Choices.Always && !await Consent.Always(Pc, w, part)) return;
            await Pc.Allow(w, part, to);
        }
        Task Pick() => Consent.Folders(Pc, w, part);
        MenuItem Way(MenuItem i, string t, string detail, Func<Task> go, bool on) { i.Header = Col(0, Text(t, 14), Tiny(detail)); i.Icon = on ? Icon("check", 15) : null; i.Click += (_, _) => Here.Do(go); return i.Called(t); }
        // Only a hand gives. To take away is always one press.
        b.Click += (_, _) => Menu(
            Way(new SureItem(), Choices.Words(Choices.Always), still ? "Without asking, once Terminal is at Always allow too." : "Without asking. You see it while it runs.", () => Set(new Grant(Level.Always, [])), choice == Choices.Always),
            Pc.CanAsk(w, part) ? Way(new SureItem(), Choices.Words(Choices.Ask), part == Parts.Terminal ? "You see each command first. In a terminal you allow, it types freely." : "You see what exactly before it happens.", () => Set(new Grant(Level.Ask, [])), choice == Choices.Ask) : null,
            Parts.HasFolders(part) ? Way(new SureItem(), "Always in folders…", Parts.InFolders(part), Pick, choice == Choices.Folders) : null,
            Way(new MenuItem(), Choices.Words(Choices.Deny), $"{w.Label} hears no, and may not ask again.", async () => { var had = Pc.Allowed(w, part); await Pc.Deny(w, part); if (had) Say.Line(SureWords.TakenBack(w.Label, part)); }, choice == Choices.Deny)).Open(b);
        return Pick;
    }

    private static string IconOf(string part) => part switch
    {
        Parts.Terminal => "terminal-window", Parts.Files => "folder", Parts.Control => "cursor-click", Parts.Screen => "monitor", Parts.Clipboard => "clipboard-text", Parts.Automation => "robot", Parts.Apps => "squares-four", "notify" => "bell", "triggers" => "lightning", "wifi" => "wifi-high", _ => "layout",
    };

    /// <summary>A part of the page the search in Settings leads to.</summary>
    private static Border Found(string name, FrameworkElement what) => Round(what, Skin.Clear, 14).Id("set-" + name);

    /// <summary>Every silicon and every part of this PC at once: what each may do shows as a sign, and a press on it changes that.</summary>
    private static FrameworkElement Table(List<Who> all)
    {
        var (g, parts) = (new Grid { Margin = new(6, 8, 6, 8) }, Pc.Offers);
        g.ColumnDefinitions.Add(new() { Width = new(3.4, GridUnitType.Star) });
        foreach (var _ in parts) g.ColumnDefinitions.Add(new() { Width = new(1, GridUnitType.Star) });
        void Put(FrameworkElement e, int row, int column) { Grid.SetRow(e, row); Grid.SetColumn(e, column); g.Children.Add(e); }
        for (var r = 0; r <= all.Count; r++) g.RowDefinitions.Add(new() { Height = GridLength.Auto });
        for (var n = 0; n < parts.Count; n++) Put(new Border { Background = Skin.Clear, Child = Icon(IconOf(parts[n]), 17, Skin.Second), Padding = new(0, 5, 0, 7) }.Tip(Parts.Name(parts[n])), 0, n + 1);
        for (var r = 0; r < all.Count; r++)
        {
            var w = all[r];
            Put(Row(8, new Avatar(w, 24), Text(w.Label, 13.5, null, null, false).Grow()).Pad(6, 3, 4, 3), r + 1, 0);
            for (var n = 0; n < parts.Count; n++)
            {
                var choice = Pc.ChoiceOf(w, parts[n]);
                var (icon, ink) = choice switch { Choices.Always => ("check-circle", Skin.Good), Choices.Folders => ("folder", Skin.Good), Choices.Ask => ("question", Skin.Accent), Choices.Deny => ("prohibit", Skin.Bad), _ => ("minus", Skin.Faint) };
                var b = new Press { Background = Skin.Clear, MinHeight = 32, Content = Icon(icon, 17, ink) }.Tip($"{Parts.Name(parts[n])}: {Choices.Words(choice)}").Called($"{w.Label}, {Parts.Name(parts[n])}: {Choices.Words(choice)}").Id($"cell:{w.Id}:{parts[n]}");
                Chooses(b, w, parts[n]);
                Put(b, r + 1, n + 1);
            }
        }
        return Card(g);
    }

    private UIElement PartRow(Who w, string part)
    {
        var choice = Pc.ChoiceOf(w, part);
        var grant = Pc.May.Chosen(w, part);
        // A script is a whole PowerShell: it is asked about for as long as a terminal is.
        var still = part == Parts.Automation && Pc.May.For(w, Parts.Terminal)?.Level != Level.Always;
        var words = Choices.Words(choice);
        Press b = null!;
        b = new Press { Background = Skin.White, BorderBrush = Skin.Line, BorderThickness = new(1), Padding = new(11, 0, 9, 0), MinHeight = 30, VerticalAlignment = VerticalAlignment.Center, Content = Row(8, Text(words, 13.5, choice switch { Choices.Deny => Skin.Bad, null => Skin.Second, _ => null }, null, false), Icon("caret-down", 12, Skin.Soft)) }.Called($"{Parts.Name(part)} for {w.Label}: {words}").Id($"choice:{part}");
        var pick = Chooses(b, w, part);
        var row = ListRow(Parts.Name(part), Parts.About(part), IconOf(part), null, b);
        if (choice == Choices.Always && still) return Col(0, row, Small("Asks until Terminal is at Always allow.").Pad(46, 0, 14, 10));
        if (choice != Choices.Folders || grant is null) return row;
        var c = Col(6, Tiny(Parts.InFolders(part)).Id($"folders:{part}"));
        foreach (var f in grant.Folders) c.Children.Add(Row(6, Icon("folder", 15, Skin.Second), Small(Pc.Folders.Home is var h && f.StartsWith(h, StringComparison.OrdinalIgnoreCase) ? "~" + f[h.Length..] : f, Skin.Second, false).Grow().Tip(f), IconBtn("x", "Take out", () => Here.Do(() => { var left = grant.Folders.Where(x => x != f).ToList(); return Pc.Allow(w, part, left.Count == 0 ? new Grant(Level.Ask, []) : new Grant(Level.Folders, left)); }), 24, Skin.Soft)));
        c.Children.Add(new Press { Sure = true, Background = Skin.Clear, Padding = new(8, 4, 8, 4), Content = Row(6, Icon("plus", 14, Skin.Accent), Text("Another folder", 13.5, Skin.Accent)) }.Left().Called("Another folder").With(p => p.Click += (_, _) => Here.Do(pick)));
        return Col(0, row, c.Pad(46, 0, 14, 10));
    }

    private FrameworkElement Advanced()
    {
        var c = Col(0);
        c.Children.Add(Card(
            ListRow("Answer from your phone too", "What asks each time can also be allowed in Beetle on your phone.", "device-mobile", null, new Switch { Sure = true, IsChecked = Pc.May.PhoneAsks, VerticalAlignment = VerticalAlignment.Center }.Called("Answer from your phone too").With(s => s.Click += (_, _) => Here.Do(() => Pc.SetPhoneAsks(s.IsChecked == true)))),
            ListRow("Secrets commands may see", Pc.May.Passed.Count == 0 ? "Beetle leaves out environment variables that look like passwords or keys." : string.Join(", ", Pc.May.Passed), "key", null, new Press { Sure = true, Background = Skin.White, BorderBrush = Skin.Line, BorderThickness = new(1), Padding = new(12, 5, 12, 5), Content = Text("Change", 14, null, FontWeights.Medium) }.Called("Change which secrets commands may see").With(b => b.Click += (_, _) => Here.Do(async () =>
            {
                if (await Here.Shell.AskFor("Names to pass on, with commas", "GITHUB_TOKEN, NPM_TOKEN", string.Join(", ", Pc.May.Passed), "Save") is { } t) { Pc.May.Passed = [.. t.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)]; _drawn = ""; Draw(); }
            }))),
            ListRow("What Beetle knows about this PC", null, "info", click: () => Here.Shell.Sheet("What Beetle knows about this PC", Col(10, Small("Told to your silicons only as far as you allow it."), Rich.Code(Pc.Registration().Indented())), 560)),
            Pc.May.Any ? ListRow("Take back all you allowed", "For every silicon. What you denied stays denied.", "prohibit", click: () => Here.Do(async () => { if (await Here.Shell.Confirm("Take back all you allowed?", "What silicons do here now ends, and each asks you again the first time. To stop them all, turn off “Silicons may use this PC”.", "Take back", true)) await Pc.TakeAll(); }), danger: true) : null));
        var rules = Pc.State["rules"].Items.Where(r => r.Said("target") is not { } t || t == Pc.Target).ToList();
        if (rules.Count > 0)
        {
            c.Children.Add(Section("Rules your silicons set"));
            c.Children.Add(Card([.. rules.Select(r => (UIElement)ListRow(r.Said("title") ?? Rules.InWords(r["when"]), $"{r["who"].Said("name") ?? r.S("handle")} · {(Rules.CannotTell(r["when"]) is { } no ? $"A PC can’t tell {no}" : r.Said("says") ?? Rules.InWords(r["when"]))}", "lightning", null, Row(6,
                Toggle(!r.B("paused"), on => Here.Do(async () => { await Here.Api.Patch($"/api/phone/rules/{r.S("id").Enc()}", J.Obj(("paused", !on))); await Pc.Reread(); }), "On"), IconBtn("trash", "Remove this rule", () => Here.Do(async () => { await Here.Api.Delete($"/api/phone/rules/{r.S("id").Enc()}"); await Pc.Reread(); }), 28, Skin.Soft))))]));
        }
        if (Clocks.Kept(Here.Hub) is { Count: > 0 } clocks)
        {
            c.Children.Add(Section("Alarms and timers"));
            c.Children.Add(Card([.. clocks.Select(k => (UIElement)ListRow(k.S("title"), Clocks.InWords(k), "alarm", null, IconBtn("trash", "Remove", () => { Clocks.Remove(Here.Hub, k.S("id")); _drawn = ""; Draw(); }, 28, Skin.Soft)))]));
        }
        var others = Pc.State["devices"].Items.Where(d => !d.B("this")).ToList();
        if (others.Count > 0)
        {
            c.Children.Add(Section("Your other devices"));
            c.Children.Add(Card([.. others.Select(d => (UIElement)ListRow(d.Said("name") ?? d.S("model"), string.Join(" · ", new[] { d.Said("os"), When.Ago(d.Said("seen_at") ?? d.Said("last_seen")) }.OfType<string>()), d.S("platform") switch { "macos" or "windows" or "linux" => "laptop", "ios" or "android" => "device-mobile", _ => "devices" }))]));
        }
        return c;
    }

    // ---------- now, and before ----------

    private FrameworkElement Activity()
    {
        var run = Pc.Runner;
        var c = Col(0);
        foreach (var w in run.Waiting) c.Children.Add(AskCard.Job(w).Pad(0, 0, 0, 12));
        if (run.Running.Count > 0)
        {
            c.Children.Add(Row(8, Title("Now").Grow(), Btn("Stop everything", Kind.Danger, "stop", () => run.StopAll())).Pad(4, 0, 0, 8));
            c.Children.Add(Card([.. run.Running.Select(i => (UIElement)Row(10, new Avatar(i.Silicon, 30), Col(1, Text(i.Silicon.Label, 14, null, FontWeights.Medium), Mono(i.IsTerminal ? i.Name : i.Job.What, 2)).Grow(), i.IsTerminal ? Btn("Look", Kind.Second, null, () => { _tab = "terminals"; Terminals.Want = i.Id; _drawn = ""; Draw(); }) : null, Btn("Stop", Kind.Second, null, () => run.StopIt(i))).Pad(14, 9, 9, 9))]));
        }
        var log = Pc.Log.Read(400).Where(l => l.S("what") is not ("started" or "allowed" or "typed")).ToList();
        c.Children.Add(Section("Everything silicons did here"));
        c.Children.Add(log.Count == 0 ? Card(ListRow("Nothing yet", "Each thing a silicon does on this PC is written down here, on this PC only.", "list-checks"))
            : Card([.. log.Take(200).Select(l => (UIElement)Tap(Row(10, Icon(l.S("what") switch { "done" => "check", "failed" => "warning", "refused" or "not allowed" => "prohibit", "stopped" => "stop", "asked" => "question", _ => "dot-outline" }, 16, l.S("what") is "failed" or "refused" ? Skin.Warn : Skin.Soft).Top().Pad(0, 3, 0, 0),
                Col(1, Mono(l.S("about"), 2), Tiny($"{l.S("name")} · {l.S("what")} · {When.Exact(l.S("at"))}")).Grow()).Pad(14, 8), () => Detail(l), 0))]));
        if (log.Count > 0) c.Children.Add(Row(6, Btn("Open the folder", Kind.Quiet, "folder-open", () => Talk.ChatFiles.Reveal(Pc.Log.At)), Btn("Forget it all", Kind.Quiet, "trash", () => Here.Do(async () => { if (await Here.Shell.Confirm("Forget what silicons did here?", "The list and what their commands printed go from this PC.", "Forget it", true)) Pc.Log.Clear(); }))).Pad(0, 8, 0, 0));
        return c;
    }

    private static TextBlock Mono(string words, int lines) => new() { Text = words.ReplaceLineEndings(" "), FontFamily = Skin.Mono, FontSize = 12.5, Foreground = Skin.Ink, TextWrapping = TextWrapping.Wrap, TextTrimming = TextTrimming.CharacterEllipsis, LineHeight = 18, MaxHeight = 18 * lines };

    private static void Detail(J l)
    {
        var printed = Pc.Log.Printed(l.S("id"));
        // It is written down whole as it starts, with what was typed into it and what a file was to say.
        var all = Pc.Log.Read(10_000).FirstOrDefault(x => x.S("id") == l.S("id") && x.S("what") == "started") ?? l;
        Here.Shell.Sheet(l.S("name"), Col(12, Rich.Code(all.S("about")), Small(string.Join(" · ", new[] { l.S("what"), l.Io("exit") is { } x ? $"exit {x}" : null, l.Said("cwd"), When.Exact(l.S("at")) }.OfType<string>())), l.Said("why") is { } why ? Text(why, 14, Skin.Warn) : null, printed.IsBlank() ? null : Section("What it printed").With(t => t.Margin = new(0)), printed.IsBlank() ? null : Rich.Code(Words.Clip(printed!, 200_000))), 680);
    }
}

/// <summary>A question that only the person at this PC answers: may this happen, and what holds from now on.</summary>
public static class AskCard
{
    // All answers look alike: none of them pulls.
    private static Press Yes(string words, string id, Action go) => new Press { Sure = true, Background = Skin.White, Hover = Skin.Muted, Down = Skin.Pressed, BorderBrush = Skin.Line, BorderThickness = new(1), Padding = new(15, 0, 15, 0), MinHeight = 36, Content = Text(words, 14, Skin.Ink, FontWeights.Medium, false).Middle() }.Called(words).Id(id).With(b => b.Click += (_, _) => go());
    private static Press No(string words, string id, Action go) => Btn(words, Kind.Second, null, go).With(b => b.MinHeight = 36).Id(id);

    /// <summary>The first time they choose, and both ways of yes let this one go ahead. After that it is about this one, with "Always allow" beside it.</summary>
    private static FrameworkElement Answers(string? choice, Who w, string part, Action<string> answer) => (choice is null ? Row(8, Three(w, [part], answer))
        : Row(8, No("Don’t allow", "dont-allow", () => answer("no")), choice == Choices.Always ? null : Yes("Always allow", "always", () => answer(Choices.Always)), Yes("Allow this one", "allow", () => answer("once")))).Right();

    /// <summary>The three choices, each with what it does for who listens to them.</summary>
    private static UIElement[] Three(Who w, IReadOnlyCollection<string> parts, Action<string> answer, bool each = true) => [.. SureWords.Order(parts).Where(a => each || a != Choices.Ask).Select(a => (UIElement)(a switch
    {
        Choices.Deny => Helps(No("Deny", "deny", () => answer(a)), $"{w.Label} can’t use it and won’t ask again"),
        Choices.Ask => Helps(Yes("Ask each time", "each", () => answer(a)), "You see each thing first"),
        _ => Helps(Yes("Always allow", "always", () => answer(a)), "Without asking"),
    }))];
    private static FrameworkElement Helps(FrameworkElement e, string what) { System.Windows.Automation.AutomationProperties.SetHelpText(e, what); return e; }

    /// <summary>A silicon's reason, as its own words: it can be wrong about them, and Beetle doesn't vouch for it.</summary>
    private static TextBlock? Reason(Who w, string why) => why.IsBlank() ? null : Small($"{w.Label} says: “{Words.Clip(why.Trim(), 400)}”");

    private static TextBlock? First(string? choice, Who w, string part) => choice is not null ? null
        : Small(SureWords.FirstTime).Id("first-time");

    private static void Do(PcLink pc, Who w, string part, string answer, Func<Task> go, Action? answered) => Here.Do(async () =>
    {
        if (answer == Choices.Always && Consent.Needs(part))
        {
            Here.Shell.Raise();
            if (!await Consent.Always(pc, w, part)) return;
        }
        var t = go();
        answered?.Invoke();
        await t;
        if (answer is Choices.Always or Choices.Ask or Choices.Deny) Say.Line(SureWords.Answered(w.Label, [part], answer));
    });

    /// <summary>With several accounts: whose silicon it is. What is chosen holds in that one alone.</summary>
    private static TextBlock? Whose(PcLink pc) => Here.Accounts.Tag(pc.Hub) is { } t ? Tiny($"{t} · {AccountMenu.Bare(pc.Hub.Session.Current?.AccountId ?? "")}").Id("ask-whose") : null;

    public static FrameworkElement Job(Core.Computer.Item i, Action? answered = null)
    {
        var pc = Here.Pcs.Of(i);
        var (w, part) = (i.Silicon, i.Job.Part);
        var choice = pc.ChoiceOf(w, part);
        return Round(Col(11, Row(10, new Avatar(w, 34), Col(0, Text($"{w.Label} would like to {Doing(i.Job)}", 15, null, FontWeights.SemiBold), Whose(pc), Reason(w, i.Job.Why)).Grow()),
            Whole(i.Job.Shown), i.Leads is { } to ? Small("That leads to " + to).Id("leads") : null, i.Job.Folder is null && i.Job.Args.Said("shell") is null ? null : Small(string.Join(" · ", new[] { i.Job.Folder is { } f ? "In " + (i.Cwd.OrNull() ?? f) : null, i.Job.Args.Said("shell") }.OfType<string>())),
            i.Job.IsTerminal ? Small(SureWords.Freely(w.Label)).Id("freely") : null, First(choice, w, part), Answers(choice, w, part, a => Do(pc, w, part, a, () => pc.Answer(i, a), answered))), Skin.White, 18, new(15), Skin.LineStrong).Called($"{w.Label} asks").Id("ask-job");
    }

    /// <summary>The same for a part that Beetle keeps, as which apps are installed: its server asks, and goes on by the answer.</summary>
    public static FrameworkElement Permit(J p, Action? answered = null, PcLink? of = null)
    {
        var pc = of ?? Here.Pc;
        var (w, part) = (new Who(p["silicon"]), p.S("part"));
        var choice = pc.ChoiceOf(w, part);
        return Round(Col(11, Row(10, new Avatar(w, 34), Col(0, Text(p.Said("title") ?? $"{w.Label} would like to use {Parts.Name(part)}", 15, null, FontWeights.SemiBold), Whose(pc)).Grow()), p.Said("text") is { } t ? Small(Words.Clip(t, 1000)) : null,
            First(choice, w, part), Answers(choice, w, part, a => Do(pc, w, part, a, () => pc.Answer(p, w, a), answered))), Skin.White, 18, new(15), Skin.LineStrong).Called($"{w.Label} asks").Id("ask-permit");
    }

    /// <summary>All of what the yes is for. It wraps and scrolls inside its own box, so that the answers stay in reach, and says when there is more below.</summary>
    private static FrameworkElement Whole(string words)
    {
        var s = Scroll(new Selectable { Text = words, FontFamily = Skin.Mono, FontSize = 13, Foreground = Skin.Ink, LineHeight = 19, TextWrapping = TextWrapping.Wrap });
        (s.MaxHeight, s.Padding, s.Focusable) = (236, new(11, 9, 11, 9), true);
        var more = Tiny("There is more below.").Id("more-below");
        more.Visibility = Visibility.Collapsed;
        s.ScrollChanged += (_, _) => more.Show(s.VerticalOffset < s.ScrollableHeight - 1);
        return Col(4, Round(s.Called("What it is, whole").Id("whole"), Skin.B(0xF7F7F8), 9, null, Skin.Line), more);
    }

    private static string Doing(Job j) => j.Part switch { Parts.Terminal => j.IsTerminal ? "open a terminal" : "run a command", Parts.Files => "use these files", Parts.Control => "use an app", Parts.Screen => "see your screen", Parts.Clipboard => "use the clipboard", Parts.Automation => "run a script", _ => "do this" };

    public static FrameworkElement Request(J r)
    {
        var (pc, who) = (Here.Pc, new Who(r["silicon"]));
        var caps = r.Strings("caps");
        var picked = caps.ToHashSet();
        void Answer(string a) => Here.Do(async () =>
        {
            if (a is not ("later" or Choices.Deny) && picked.Count == 0) { Say.Line("Turn on at least one, or choose Deny."); return; }
            var chosen = caps.Where(picked.Contains).ToList();
            if (a == Choices.Always) foreach (var p in chosen) if (!await Consent.Always(pc, who, p)) return;
            await pc.Answer(r, a, chosen.Count > 0 ? chosen : null);
            Say.Line(SureWords.Answered(who.Label, chosen.Count > 0 ? chosen : caps, a));
        });
        // What becomes of it, in the same place, for whoever wants to know.
        var what = Small(SureWords.WhatHappens(who.Label, !Here.Repo.Space.IsOrg && Here.Repo.Silicons.Any(s => s.Id == who.Id))).Id("what-happens");
        what.Visibility = Visibility.Collapsed;
        Press more = null!;
        more = Btn("What happens with it?", Kind.Quiet, null, () => { what.Show(true); more.Show(false); }).Left().Id("what-happens-open");
        return Round(Col(11, Row(10, new Avatar(who, 34), Col(0, Text(r.Said("title") ?? $"{who.Label} would like to use this PC", 15, null, FontWeights.SemiBold), Whose(pc), r.Said("text") is { } text ? Small(text) : Reason(who, r.S("why"))).Grow()),
            Card([.. caps.Select(c => (UIElement)ListRow(Parts.Name(c), Parts.About(c), null, null, Toggle(true, on => { if (on) picked.Add(c); else picked.Remove(c); }, Parts.Name(c))))]),
            Small(SureWords.OnlyFor(who.Label)), more, what,
            Row(8, [Btn("Decide later", Kind.Quiet, null, () => Answer("later")).Id("later"), .. Three(who, caps, Answer, caps.All(c => !Parts.Asks(c) || pc.CanAsk(who, c)))]).Right()), Skin.White, 18, new(15), Skin.LineStrong).Called($"{who.Label} asks").Id("ask-access");
    }
}

/// <summary>Said before a silicon may do more here without being asked about.</summary>
public static class Consent
{
    public static bool Needs(string part) => part is Parts.Terminal or Parts.Automation or Parts.Files or Parts.Control;

    /// <summary>Without asking each time is a lot: Windows Hello says it is really them, where it is set up. Some folders can be picked instead.</summary>
    public static async Task<bool> Always(PcLink pc, Who w, string part)
    {
        if (!Needs(part)) return true;
        (string, Action)? folders = Parts.HasFolders(part) ? ("Choose folders", () => Here.Do(() => Folders(pc, w, part))) : null;
        if (!await Here.Shell.Confirm(SureWords.Always(w.Label, part), folders)) return false;
        return part == Parts.Control || await Hello.Sure($"{w.Label} may use this PC without asking");
    }

    /// <summary>Folders it may work in without asking, beside those it has.</summary>
    public static async Task Folders(PcLink pc, Who w, string part)
    {
        var d = new Microsoft.Win32.OpenFolderDialog { Title = $"Folders for {w.Label}. {Parts.InFolders(part)}", Multiselect = true };
        if (d.ShowDialog(Here.Shell) != true) return;
        var fine = d.FolderNames.Where(f => { if (pc.Folders.Beetles(f)) { Say.Line("Beetle’s own folder stays closed."); return false; } if (pc.Folders.HoldsSecrets(f)) { Say.Line("Saved passwords are in there. Pick another folder."); return false; } if (part == Parts.Terminal && pc.Folders.HoldsCareful(f)) { Say.Line("PowerShell or Windows starts by itself what is in there. Pick another folder, or one inside it."); return false; } if (Path.GetPathRoot(f) == f || string.Equals(f.TrimEnd('\\'), pc.Folders.Home.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) { Say.Line("That is nearly everything. Pick a folder inside it."); return false; } return true; }).ToList();
        if (fine.Count > 0) await pc.Allow(w, part, new Grant(Level.Folders, [.. (pc.May.Chosen(w, part)?.Folders ?? []).Concat(fine).Distinct(StringComparer.OrdinalIgnoreCase)]));
    }
}

/// <summary>The same questions in a small window on top, wherever they are in Beetle or outside it.</summary>
public sealed class AskWindow : Window
{
    private static readonly Dictionary<string, AskWindow> All = [];

    // Also while This PC is open: only two of its tabs show questions, and one that is up there goes from sight with the page.
    public static void Open(PcLink pc, Core.Computer.Item i) => Open(pc, i.Id, i.Silicon, i.Job.Part, close => AskCard.Job(i, close), () => i.Stage != Stage.Asking);
    public static void Open(PcLink pc, J permit) => Open(pc, permit.S("id"), new Who(permit["silicon"]), permit.S("part"), close => AskCard.Permit(permit, close, pc), () => pc.Permits.All(p => p.S("id") != permit.S("id")));

    private static void Open(PcLink pc, string id, Who who, string part, Func<Action, FrameworkElement> card, Func<bool> over)
    {
        if (All.ContainsKey(id)) return;
        var w = new AskWindow { Title = $"{who.Label} asks", Icon = Here.Shell.Icon, Width = 460, SizeToContent = SizeToContent.Height, MaxHeight = 620, ResizeMode = ResizeMode.NoResize, WindowStyle = WindowStyle.ToolWindow, Topmost = true, ShowActivated = false, Background = Skin.Canvas, FontFamily = Skin.Font, UseLayoutRounding = true };
        string? choice = null;
        void Draw() { choice = pc.ChoiceOf(who, part); w.Content = Scroll(card(w.Close).Pad(12)); }
        Draw();
        // In the corner, the next one a little higher. On a small screen it is less tall, and scrolls.
        var a = SystemParameters.WorkArea;
        w.MaxHeight = Math.Min(w.MaxHeight, a.Height - 36);
        w.SizeChanged += (_, _) => (w.Left, w.Top) = (a.Right - w.ActualWidth - 18, Math.Max(a.Top + 18, a.Bottom - w.ActualHeight - 18 - (All.Count - 1) * 26));
        // They may have chosen in another question meanwhile: then this one asks only about itself.
        void Look() { if (over()) w.Close(); else if (pc.ChoiceOf(who, part) != choice) Draw(); }
        pc.Changed += Look;
        w.Closed += (_, _) => { All.Remove(id); pc.Changed -= Look; };
        All[id] = w;
        w.Show();
    }
}
