namespace Beetle.App.Views;

/// <summary>What each mind of a silicon is told: its DNA part by part, the text of its files, and its genes. For one that exists and for one about to be made.</summary>
public sealed class MindsEditor(IMinds m, string who) : Border
{
    private string? _mind, _part;
    /// <summary>Something was changed here.</summary>
    public event Action? Changed;

    public void Draw() => Child = Make();
    private void Told() { Draw(); Changed?.Invoke(); }

    private static string TitleOf(J p) => p.S("kind") switch { "words" => p.S("text"), "command" => "Runs: " + p.S("text"), "gene" => "Gene: " + p.S("text"), _ => FileName(p.S("path")) };
    private void Undone() => Here.Do(async () => { await m.Undo(); Told(); });

    private FrameworkElement Make()
    {
        var v = m.View ?? J.Null;
        var minds = v["minds"].Items;
        var mind = minds.FirstOrDefault(x => x.S("name") == _mind) ?? minds.FirstOrDefault() ?? J.Null;
        var name = mind.S("name");
        var dna = mind["dna"].Items.ToList();
        var files = v["files"].Items.ToDictionary(f => f.S("path"));
        async void Set(IEnumerable<J> parts) { if (await m.SaveDna(name, parts)) { Say.Line("Saved.", "Undo", Undone); Told(); } }
        void Move(int from, int to) { var all = dna.ToList(); (all[from], all[to]) = (all[to], all[from]); Set(all); }
        var rows = dna.Select((p, i) =>
        {
            var key = p.S("kind") + ":" + (p.Said("path") ?? p.S("text"));
            Press more = null!;
            more = IconBtn("dots-three", "More", () => Menu(i > 0 ? Item("Move up", "arrow-up", () => Move(i, i - 1)) : null, i < dna.Count - 1 ? Item("Move down", "arrow-down", () => Move(i, i + 1)) : null,
                Item("Take out", "trash", () => Set(dna.Where((_, x) => x != i)), true)).Open(more), 28, Skin.Second);
            var head = ListRow(Words.Clip(TitleOf(p), 90), p.S("kind") == "file" ? p.S("path") : null, p.S("kind") switch { "words" => "quotes", "command" => "terminal-window", "gene" => "dna", _ => "file-text" }, null, m.Locked ? null : more, () => { _part = _part == key ? null : key; Draw(); });
            if (_part != key || p.S("kind") == "gene") return (UIElement)head;
            var file = p.S("kind") == "file" ? files.GetValueOrDefault(p.S("path")) : null;
            var box = new Box { Text = file?.S("text") ?? p.S("text"), AcceptsReturn = p.S("kind") != "command", TextWrapping = TextWrapping.Wrap, FontFamily = Skin.Mono, FontSize = 13, MinHeight = file is null ? 60 : 220, MaxHeight = 460, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, VerticalContentAlignment = VerticalAlignment.Top, IsReadOnly = m.Locked };
            var save = Btn("Save", Kind.Primary).Does(async () =>
            {
                if (file is not null) { if (await m.SavePrompt(p.S("path"), box.Text)) { Say.Line("Saved.", "Undo", Undone); Told(); } }
                else if (box.Text.Trim().Length > 0) Set(dna.Select((x, at) => at == i ? J.Obj(("kind", p.S("kind")), ("text", box.Text.Trim())) : x));
            });
            var back = file?["default"].Text is { } usual && usual != box.Text ? Btn("Back to the default", Kind.Quiet, null, () => box.Text = usual) : null;
            return Col(0, head, Col(8, box, m.Locked ? null : Row(8, save, back)).Pad(14, 0, 14, 14));
        });
        Press add = null!;
        add = Btn("Add", Kind.Second, "plus", () => Menu([
            Item("Words", "quotes", () => Here.Do(async () => { if (await Here.Shell.AskFor("What it should know or do", "Answer in one short paragraph unless asked for more.", "", "Add") is { } t) Set(dna.Append(J.Obj(("kind", "words"), ("text", t)))); })),
            Item("A command on its computer", "terminal-window", () => Here.Do(async () => { if (await Here.Shell.AskFor("The mind reads what this prints", "date", "", "Add") is { } t) Set(dna.Append(J.Obj(("kind", "command"), ("text", t)))); })),
            .. files.Keys.Where(f => dna.All(p => p.S("path") != f)).Select(f => (object)Item(FileName(f), "file-text", () => Set(dna.Append(J.Obj(("kind", "file"), ("path", f))))))]).Open(add));
        var genes = v["genes"].Items;
        return Col(14, Small($"What {who} is told, part by part. A mind is one of the ways it thinks; its DNA is the list it reads before every turn."),
            m.Locked ? Round(Text("This silicon’s file is written by hand. Change it there to change what it reads.", 14, Skin.Warn), Skin.WarnSoft, 12, new(13, 10, 13, 10)) : null,
            Row(8, Choice([.. minds.Select(x => (x.S("name"), SiliconSettings.Mind(x.S("name")).Name))], name, n => { _mind = n; _part = null; Draw(); }).Left().Grow(), m.CanUndo && !m.Locked ? Btn("Undo", Kind.Quiet, "arrow-counter-clockwise", Undone) : null,
                m.Locked || mind["defaultDna"] is not { IsArray: true } usualDna || usualDna.ToString() == mind["dna"].ToString() ? null : Btn("Back to the default", Kind.Quiet, null, () => Set(usualDna.Items)), m.Locked ? null : add),
            Card([.. rows]),
            genes.Count == 0 ? null : Section("Genes").With(t => t.Margin = new(4, 6, 0, -6)),
            genes.Count == 0 ? null : Card([.. genes.Select(g => (UIElement)ListRow(g.Said("title") ?? g.S("id"), g.Said("description"), "dna", null, Toggle(g.B("on"), async on => { if (await m.SaveGenes(genes.Where(x => x.S("id") == g.S("id") ? on : x.B("on")).Select(x => x.S("id")))) Told(); }, g.Said("title") ?? g.S("id")).With(t => t.IsEnabled = !m.Locked)))]));
    }

    private static string FileName(string path) => path switch
    {
        "prompts/silicon.md" => "Who it is", "prompts/intuit.md" => "How it talks with you", "prompts/advisor.md" => "How it thinks things through", "prompts/worker.md" => "How it does the work", "prompts/tools.md" => "Its tools",
        "memories/worker_skills.md" => "What its worker can do", "memories/surface.md" => "What it always remembers", "memories/creativity-algo.md" => "How to be creative", "memories/diary.md" => "Its diary",
        _ => Path.GetFileNameWithoutExtension(path).Replace('-', ' ').Replace('_', ' ') is { Length: > 0 } n ? char.ToUpper(n[0]) + n[1..] : path,
    };
}

public static class ModelPick
{
    public static readonly Dictionary<string, string> Kinds = new()
    {
        ["fast"] = "Fast", ["code"] = "Good at code", ["research"] = "Careful and thorough", ["design"] = "Good at design", ["economy"] = "Cheapest that does the job", ["open-weight"] = "Open models only",
        ["general"] = "General", ["writing"] = "Writing", ["gpt"] = "GPT", ["gemini"] = "Gemini", ["claude"] = "Claude",
    };
    public static string Kind(J c) { var first = c["order"].Items.FirstOrDefault(x => x.B("healthy")) ?? c["order"][0]; return string.Join(" · ", new[] { Kinds.GetValueOrDefault(c.S("id")) ?? c.Said("label") ?? c.S("id"), first.Said("label") }.OfType<string>()); }
    public static string Name(J m) => string.Join(" · ", new[] { m.Said("label") ?? m.S("name"), m.Said("accountLabel") ?? m.Said("provider") }.OfType<string>());
    public static readonly (string Value, string Words)[] Efforts = [("none", "None"), ("minimal", "Minimal"), ("low", "Low"), ("medium", "Medium"), ("high", "High"), ("xhigh", "Extra high"), ("max", "Max"), ("ultra", "Ultra"), ("persistent", "Persistent")];

    /// <summary>One mind and what it thinks with. <paramref name="set"/> is what was chosen for it; <paramref name="usual"/> what it has when nothing was.</summary>
    public static FrameworkElement Card(string mind, J all, string set, string usual, J options, string? note, Action? reset, Action<string> model, Action<J> option)
    {
        var (title, about) = SiliconSettings.Mind(mind);
        var chosen = set.OrNull() ?? usual;
        var one = all["models"].Items.FirstOrDefault(m => m.S("address") == chosen);
        var efforts = one?["efforts"].IsArray == true ? one.Strings("efforts") : ["none", "low", "medium", "high", "xhigh", "max"];
        var choices = new List<(string, string)>();
        choices.AddRange(all["categories"].Items.Select(c => (c.S("id"), Kind(c) + (c.S("id") == usual ? " (default)" : ""))));
        choices.AddRange(all["models"].Items.Select(m => (m.S("address"), Name(m))));
        return Ui.Make.Card(Col(11, Row(10, Col(1, Text(title, 15, null, FontWeights.SemiBold), Small(about)).Grow(), reset is null ? null : IconBtn("arrow-counter-clockwise", "Back to its default", reset, 30, Skin.Second)),
            Choice(choices, chosen, model, "Its default").Left(), note is null ? null : Small(note),
            Row(14, Col(4, Small("Thinking level"), Choice([("", "Default"), .. Efforts.Where(e => efforts.Contains(e.Value))], options.Said("effort") ?? "", v => option(options.With("effort", v.OrNull())))),
                one is not null && one["supportsFastMode"].Flag == false ? null : Col(4, Small("Fast mode"), Choice([("", "Default"), ("true", "On"), ("false", "Off")], options["fastMode"].Flag switch { true => "true", false => "false", _ => "" }, v => option(options.With("fastMode", v.Length == 0 ? null : v == "true")))))).Pad(15, 12, 12, 15));
    }
}
