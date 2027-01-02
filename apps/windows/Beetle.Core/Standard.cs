namespace Beetle.Core;

/// <summary>A colour as silicons name it (server/widgets.js): a tone, ink, muted, faint, white, black or #rrggbb.</summary>
public static class Tones
{
    public sealed record Tone(int Fill, int Ink, int Tint);

    public static readonly IReadOnlyDictionary<string, Tone> All = new Dictionary<string, Tone>
    {
        ["blue"] = new(0x0562ef, 0x074db7, 0xe1ecfd), ["violet"] = new(0x7747ff, 0x5528ce, 0xede7ff), ["green"] = new(0x0db879, 0x087c54, 0xdef6ee), ["amber"] = new(0xf3ad20, 0x9c6300, 0xfdf2db),
        ["orange"] = new(0xf48120, 0xaa4700, 0xfeefe2), ["coral"] = new(0xf15f55, 0xb92c27, 0xfde9e7), ["rose"] = new(0xed4e9d, 0xae2570, 0xfde6f1), ["gray"] = new(0x737373, 0x353535, 0xf3f3f3),
    };

    private static int? Hex(string? s) => s is { Length: 7 } && s[0] == '#' && int.TryParse(s.AsSpan(1), System.Globalization.NumberStyles.HexNumber, null, out var n) ? n : null;

    /// <summary>As the colour of an icon, a button or a bar.</summary>
    public static int? Fill(string? name) => name switch { null or "" => null, "ink" => 0x1b1b1b, "muted" => 0x555555, "faint" => 0xa4a4a4, "white" => 0xffffff, "black" => 0, _ => All.TryGetValue(name, out var t) ? t.Fill : Hex(name) };
    /// <summary>As words on a light ground.</summary>
    public static int? Text(string? name) => name is not null && All.TryGetValue(name, out var t) ? t.Ink : Fill(name);
    /// <summary>As the ground behind something: a tone is its tint.</summary>
    public static int? Ground(string? name) => name is not null && All.TryGetValue(name, out var t) ? t.Tint : name == "muted" ? 0xf3f3f3 : Fill(name);
    /// <summary>White or ink, whichever reads better on it.</summary>
    public static int On(int rgb)
    {
        static double L(int c) { var v = c / 255.0; return v <= 0.03928 ? v / 12.92 : Math.Pow((v + 0.055) / 1.055, 2.4); }
        var l = 0.2126 * L(rgb >> 16 & 255) + 0.7152 * L(rgb >> 8 & 255) + 0.0722 * L(rgb & 255);
        return 1.05 / (l + 0.05) >= 3 ? 0xffffff : 0x1b1b1b;
    }

    /// <summary>The tone a name always gets, the same on every Beetle (web/util.js).</summary>
    public static string Of(string key)
    {
        string[] order = ["blue", "violet", "green", "orange", "rose", "amber", "coral"];
        uint n = 0;
        foreach (var c in key) n = unchecked(n * 31 + c);
        return order[n % (uint)order.Length];
    }
}

/// <summary>A part of a layout: a silicon's panel or its widget. What this app does not know draws as its children, or as nothing.</summary>
public sealed record Node(J Raw)
{
    public string Type => Raw.Type;
    public string Id => Raw.S("id");
    public string? Key => Raw.Said("key");
    public List<Node> Children => Raw["children"].Items.Where(x => x.IsObject).Select(x => new Node(x)).ToList();
    public IEnumerable<Node> Walk() => Children.SelectMany(c => c.Walk()).Prepend(this);
    public static readonly string[] Known = ["col", "row", "stack", "grid", "pages", "text", "countdown", "icon", "image", "progress", "chart", "check", "button", "spacer", "divider", "input", "toggle", "select", "tabs", "list"];
    public bool IsKnown => Known.Contains(Type);
}

public sealed record ChatAction(string Id, string Label, string? Icon, string Place, string? Color, string? By, string? Opens, string? Sends, bool Tells)
{
    public ChatAction(J j) : this(j.S("id"), j.S("label"), j.Said("icon"), j.So("place") ?? "header", j.Said("color"), j.Said("by"), j.Said("opens"), j.Said("sends"), j.B("tells")) { }
}

public sealed record Panel(string Id, string Title, string? Icon, string Place, Node Layout, string? By)
{
    public Panel(J j) : this(j.S("id"), j.S("title"), j.Said("icon"), j.So("place") ?? "sheet", new Node(j["layout"]), j.Said("by")) => (Resize, Toggle) = (j["resize"].Flag ?? true, j["toggle"].Flag ?? true);
    /// <summary>A sidebar can be made wider, and put away, unless its silicon says no.</summary>
    public bool Resize { get; init; } = true;
    public bool Toggle { get; init; } = true;
}

/// <summary>What a silicon added to a chat (docs/standard-interface.md): buttons, panels and colours, never code.</summary>
public sealed record Standard(IReadOnlyDictionary<string, string> Theme, IReadOnlyList<string> Hidden, IReadOnlyList<ChatAction> Actions, IReadOnlyList<Panel> Panels)
{
    public static readonly Standard None = new(new Dictionary<string, string>(), [], [], []);
    private static readonly string[] ActionPlaces = ["header", "composer", "message"], PanelPlaces = ["sheet", "sidebar", "banner"];

    public static Standard Read(J j)
    {
        static bool Here(J x) => x.Said("on") is null or "desktop";
        var panels = j["panels"].Items.Where(Here).Select(x => new Panel(x)).Where(p => p.Id.Length > 0 && PanelPlaces.Contains(p.Place)).ToList();
        var actions = j["actions"].Items.Where(Here).Select(x => new ChatAction(x)).Where(a => a.Id.Length > 0 && ActionPlaces.Contains(a.Place) && (a.Opens is null ? a.Sends is not null || a.Tells : panels.Any(p => p.Id == a.Opens))).ToList();
        return new(j["theme"].Fields.Where(f => Tones.Fill(f.Value.Text) is not null).ToDictionary(f => f.Key, f => f.Value.Text!), j.Strings("hidden"), actions, panels);
    }

    public bool IsEmpty => Theme.Count == 0 && Hidden.Count == 0 && Actions.Count == 0 && Panels.Count == 0;
    public bool Hides(string part) => Hidden.Contains(part);
    public Panel? Panel(string id) => Panels.FirstOrDefault(p => p.Id == id);
    /// <summary>The panels beside the messages. They are one column, so it stays as it is only when every one of them says so.</summary>
    public IReadOnlyList<Panel> Sidebars => [.. Panels.Where(p => p.Place == "sidebar")];
    public bool SideResizes => Sidebars.Any(p => p.Resize);
    public bool SideCloses => Sidebars.Any(p => p.Toggle);
    public IEnumerable<ChatAction> At(string place) => Actions.Where(a => a.Place == place);
}

/// <summary>One chat's standard interface, live: what it is, what it keeps, and what a person does with it.</summary>
public sealed class Interface(Api api, string at)
{
    private readonly Dictionary<string, J> _kept = [];
    private readonly Dictionary<string, long> _marks = [];
    private int _reading;
    private bool _due;

    public Standard Now { get; private set; } = Standard.None;
    public int Version { get; private set; }
    public bool Group { get; private set; }
    public string? Problem { get; private set; }

    /// <summary>The interface itself is another one now.</summary>
    public event Action? Changed;
    /// <summary>A value it keeps changed: which one.</summary>
    public event Action<string>? Kept;
    public event Action<string>? Said;
    /// <summary>What the person calls someone, by id.</summary>
    public Func<string, string?>? NameOf { get; init; }

    public async Task Load()
    {
        var turn = ++_reading;
        _due = true;
        for (var tries = 0; ; tries++)
        {
            try
            {
                var r = await api.Get($"{at}/custom?on=desktop");
                if (turn == _reading) Take(r);
                return;
            }
            catch (ApiError e) when (e.Soft && tries < 3) { await Task.Delay(1500); if (turn != _reading) return; }
            catch (ApiError) { return; }                             // none yet, or out of reach: the chat stays as it is, and it is read again with the next line
        }
    }

    public void Take(J r)
    {
        _due = false;
        Version = r.I("version");
        Group = r.S("scope") == "group";
        Now = Standard.Read(r["standard"]);
        var mark = r.Lo("readAt") ?? 0;
        var news = new List<string>();
        foreach (var k in _kept.Keys.Where(k => !r["storage"].Has(k) && Mark(k) <= mark).ToList()) { _kept.Remove(k); news.Add(k); }
        foreach (var (k, v) in r["storage"].Fields) if (Mark(k) <= mark) { if (!Value(k).Equals(v)) news.Add(k); _kept[k] = v; _marks[k] = mark; }
        // A panel that is still the same is not drawn again, so what it shows has to hear of a new value by itself.
        foreach (var k in news) Kept?.Invoke(k);
        Changed?.Invoke();
    }

    private long Mark(string k) => _marks.GetValueOrDefault(k, -1);

    public void OnEvent(J e)
    {
        // Also when it names the version that is here, while another is on its way: that one may be old by now.
        if (e.Type == "custom" && (_due || e.I("version") != Version)) _ = Load();
        else if (e.Type == "storage" && e.Said("key") is { } k)
        {
            var mark = e.Lo("mark") ?? 0;
            if (mark < Mark(k)) return;
            Set(k, e["value"], mark);
        }
    }

    private void Set(string key, J value, long? mark = null)
    {
        if (value.IsNull) _kept.Remove(key); else _kept[key] = value;
        if (mark is { } m) _marks[key] = m;
        Kept?.Invoke(key);
    }

    // ---------- values ----------

    public J Value(string? key) => key is not null && _kept.TryGetValue(key, out var v) ? v : J.Null;
    // One of the wrong kind counts as missing.
    public string Text(Node n) => Value(n.Key) is { } v && (v.IsText || v.IsNumber) ? v.Text ?? "" : n.Raw.S("text");
    public bool On(Node n) => Value(n.Key).Flag ?? n.Raw.B("checked");
    public double? Progress(Node n) => Value(n.Key) is { IsNumber: true } v ? Math.Clamp(v.Number!.Value, 0, 1) : n.Raw.D("value") is { } d ? Math.Clamp(d, 0, 1) : null;
    public List<double> Values(Node n) => (Value(n.Key) is { IsArray: true } v && v.Items.Count > 0 && v.Items.All(x => x.IsNumber) ? v : n.Raw["values"]).Items.Select(x => x.Number ?? 0).ToList();
    public string? Chosen(Node n) => Value(n.Key) is { IsNull: false } v && n.Raw["options"].Items.Any(o => o.S("value") == v.Text) ? v.Text : n.Raw.Said("value");
    public string Typed(Node n) => Value(n.Key) is { } v && (v.IsText || v.IsNumber) ? v.Text ?? "" : "";

    public sealed record Row(string Id, string Text, string? Detail, bool Checked, string? By);
    public List<Row> Rows(Node n) => RowsOf(Value(n.Key)).Select(r => new Row(r.S("id"), r.S("text"), r.Said("detail"), r.B("checked"), r.Said("by"))).ToList();

    // As Beetle reads them (server/interface-standard.js): those without words are none, and one without an id is known by its place among the rest.
    private static List<J> RowsOf(J v) => v.Items.Select(r => r.IsText ? J.Obj(("text", r)) : r).Where(r => r.IsObject && r["text"].IsText && !r.S("text").IsBlank())
        .Select((r, i) => r["id"].Text is { } id && RowId.IsMatch(id) ? r.With("id", id) : r.With("id", $"r{i + 1}")).Take(200).ToList();
    private static readonly System.Text.RegularExpressions.Regex RowId = new(@"^[A-Za-z0-9_-]{1,40}\z");

    // ---------- what a person does ----------

    /// <summary>One of its buttons, and the message whose menu it was in. Beetle finds that one's words by the id the thread has for it, not by its code.</summary>
    public Task Tap(ChatAction a, Entry? about = null) => Post(J.Obj(("action", a.Id), ("message", about?.Id)), null);
    public Task Tap(Panel p, string part) => Post(J.Obj(("panel", p.Id), ("part", part)), null);
    public Task Put(Panel p, Node n, J value) => Post(J.Obj(("panel", p.Id), ("part", n.Id), ("value", value)), n.Key is { } k ? (k, value) : null);
    public Task Submit(Panel p, Node n, string text) => Post(J.Obj(("panel", p.Id), ("part", n.Id), ("value", text), ("submit", true)), null);

    public Task Add(Panel p, Node n, string text)
    {
        var id = Guid.NewGuid().ToString("N")[..12];
        var row = J.Obj(("id", id), ("text", text.Trim()), ("checked", n.Raw.B("check") ? false : null));
        return Post(J.Obj(("panel", p.Id), ("part", n.Id), ("do", "add"), ("text", text.Trim()), ("item", id)), (n.Key!, J.Arr(RowsOf(Value(n.Key)).Append(row))));
    }

    public Task Check(Panel p, Node n, Row row, bool on) =>
        Post(J.Obj(("panel", p.Id), ("part", n.Id), ("do", "check"), ("item", row.Id), ("value", on)), (n.Key!, J.Arr(RowsOf(Value(n.Key)).Select(r => r.S("id") == row.Id ? r.With("checked", on) : r))));

    public Task Remove(Panel p, Node n, Row row) =>
        Post(J.Obj(("panel", p.Id), ("part", n.Id), ("do", "remove"), ("item", row.Id)), (n.Key!, J.Arr(RowsOf(Value(n.Key)).Where(r => r.S("id") != row.Id))));

    // Shown at once, then told; put back when it did not work.
    private async Task Post(J body, (string Key, J Value)? shown)
    {
        J? was = null;
        if (shown is { } s) { was = Value(s.Key); Set(s.Key, s.Value); }
        body = body.With("id", Guid.NewGuid().ToString("N")).With("version", Version);
        for (var tries = 0; ; tries++)
        {
            try
            {
                var r = await api.Post($"{at}/custom/tap", body);
                foreach (var (k, v) in r["storage"].Fields) { var mark = r["marks"].Lo(k) ?? 0; if (mark >= Mark(k)) Set(k, v, mark); }
                if (r["told"].Flag == false && r.Said("why") is { } why) Said?.Invoke(why);
                else if (r.B("later")) Said?.Invoke($"{(r.Said("by") is { } by ? NameOf?.Invoke(by) : null) ?? "The silicon"} is starting. It will hear this.");
                return;
            }
            // The same id again does nothing twice.
            catch (ApiError e) when (e.Soft && tries < 2) { await Task.Delay(1500); }
            catch (ApiError e)
            {
                if (shown is { } b && was is not null && Value(b.Key).Equals(b.Value)) Set(b.Key, was);
                if (e.Status == 409) await Load();
                Said?.Invoke(e.Saying);
                return;
            }
        }
    }
}

/// <summary>A silicon's widget (server/widgets.js) as the same parts a panel is made of, and as the cards Windows' widgets board draws.</summary>
public static class WidgetLook
{
    /// <summary>Its own design for this size, or Beetle's usual arrangement of what it says.</summary>
    public static Node Tree(J w, string size)
    {
        if (w["layouts"][size].IsObject) return new(w["layouts"][size]);
        if (w["layout"].IsObject) return new(w["layout"]);
        var tone = w.So("tone") ?? "blue";
        var parts = new List<J>
        {
            J.Obj(("type", "row"), ("gap", 8), ("align", "center"), ("children", J.Arr(new[]
            {
                w.Said("icon") is { } icon ? J.Obj(("type", "icon"), ("icon", icon), ("size", 20), ("color", tone)) : null,
                J.Obj(("type", "col"), ("grow", true), ("children", J.Arr(new[] { J.Obj(("type", "text"), ("text", w.S("title")), ("weight", "medium"), ("lines", 1)), w.Said("note") is { } note ? J.Obj(("type", "text"), ("text", note), ("size", 12), ("color", "muted"), ("lines", 1)) : null }.OfType<J>()))),
            }.OfType<J>()))),
        };
        if (w.Said("value") is { } value) parts.Add(J.Obj(("type", "text"), ("text", value), ("size", size == "small" ? 28 : 34), ("weight", "bold"), ("color", tone)));
        if (w.Said("countdown") is { } to) parts.Add(J.Obj(("type", "countdown"), ("to", to), ("size", size == "small" ? 26 : 32), ("weight", "bold"), ("color", tone)));
        if (w.Said("label") is { } label) parts.Add(J.Obj(("type", "text"), ("text", label), ("size", 13), ("color", "muted")));
        if (w.D("progress") is { } p) parts.Add(J.Obj(("type", "progress"), ("value", p), ("color", tone), ("label", w.Said("progress_label"))));
        var rows = size switch { "small" => 2, "medium" => 3, _ => 8 };
        parts.AddRange(w["rows"].Items.Take(rows).Select(r => r["check"].IsBool
            ? J.Obj(("type", "check"), ("id", r.S("id")), ("text", r.S("text")), ("detail", r.Said("detail")), ("checked", r.B("check")), ("color", tone))
            : J.Obj(("type", "row"), ("gap", 8), ("align", "center"), ("children", J.Arr(new[]
            {
                r.Said("icon") is { } i ? J.Obj(("type", "icon"), ("icon", i), ("size", 16), ("color", "muted")) : null, J.Obj(("type", "text"), ("text", r.S("text")), ("grow", true), ("lines", 1)),
                r.Said("detail") is { } d ? J.Obj(("type", "text"), ("text", d), ("size", 12), ("color", "muted"), ("lines", 1)) : null,
            }.OfType<J>())))));
        if (w["buttons"].Items.Count > 0 && size != "small")
            parts.Add(J.Obj(("type", "row"), ("gap", 8), ("children", J.Arr(w["buttons"].Items.Take(3).Select(b => J.Obj(("type", "button"), ("id", b.S("id")), ("label", b.S("label")), ("icon", b.Said("icon")), ("color", tone), ("style", "soft"), ("grow", true)))))));
        return new(J.Obj(("type", "col"), ("gap", 10), ("children", J.Arr(parts))));
    }

    /// <summary>The same as an Adaptive Card. What a card has no part for (a ring, a chart, an icon by name) is said in words, or left out.</summary>
    public static J Card(J w, string size)
    {
        var body = Cards(Tree(w, size)).ToList();
        return J.Obj(("type", "AdaptiveCard"), ("$schema", "http://adaptivecards.io/schemas/adaptive-card.json"), ("version", "1.5"), ("body", J.Arr(body)),
            ("selectAction", w.Said("link") is { } l && l.StartsWith("https://", StringComparison.Ordinal) ? J.Obj(("type", "Action.OpenUrl"), ("url", l)) : J.Obj(("type", "Action.Execute"), ("verb", "open"))));
    }

    private static string Color(string? c) => c switch { "muted" or "faint" => "Default", "green" => "Good", "amber" or "orange" => "Warning", "coral" or "rose" => "Attention", null or "ink" or "black" or "gray" or "white" => "Default", _ => "Accent" };

    private static IEnumerable<J> Cards(Node n)
    {
        var r = n.Raw;
        switch (n.Type)
        {
            case "col" or "stack" or "tabs":
                yield return J.Obj(("type", "Container"), ("items", J.Arr(n.Children.SelectMany(Cards))), ("spacing", "Small"));
                break;
            case "row":
                yield return J.Obj(("type", "ColumnSet"), ("columns", J.Arr(n.Children.Where(c => c.Type is not "spacer").Select(c => J.Obj(("type", "Column"), ("width", c.Raw["grow"].IsNull ? "auto" : "stretch"), ("verticalContentAlignment", "Center"), ("items", J.Arr(Cards(c))))))));
                break;
            case "grid":
                foreach (var line in n.Children.Chunk(Math.Clamp(r.Io("columns") ?? 2, 1, 4)))
                    yield return J.Obj(("type", "ColumnSet"), ("columns", J.Arr(line.Select(c => J.Obj(("type", "Column"), ("width", "stretch"), ("items", J.Arr(Cards(c))))))));
                break;
            case "pages": foreach (var c in n.Children.Take(1).SelectMany(Cards)) yield return c; break;
            case "text":
                yield return J.Obj(("type", "TextBlock"), ("text", Plain(r.S("text"))), ("wrap", r.Io("lines") is not 1), ("maxLines", r.Io("lines")), ("size", (r.D("size") ?? 14) switch { >= 26 => "ExtraLarge", >= 20 => "Large", >= 16 => "Medium", <= 12 => "Small", _ => "Default" }),
                    ("weight", r.S("weight") is "bold" or "medium" ? "Bolder" : "Default"), ("isSubtle", r.S("color") is "muted" or "faint" ? true : null), ("color", Color(r.Said("color"))), ("horizontalAlignment", r.S("align") switch { "center" => "Center", "end" or "right" => "Right", _ => "Left" }));
                break;
            case "countdown": yield return J.Obj(("type", "TextBlock"), ("text", When.Until(r.S("to"))), ("size", "ExtraLarge"), ("weight", "Bolder"), ("color", Color(r.Said("color")))); break;
            case "image" when r.S("url").StartsWith("https://", StringComparison.Ordinal): yield return J.Obj(("type", "Image"), ("url", r.S("url")), ("altText", r.S("label"))); break;
            case "progress":
            {
                var p = Math.Clamp(r.D("value") ?? 0, 0, 1);
                var full = (int)Math.Round(p * 12);
                yield return J.Obj(("type", "TextBlock"), ("text", $"{new string('▰', full)}{new string('▱', 12 - full)}  {(r.Said("label") is { } l ? Plain(l) + " " : "")}{p * 100:0}%"), ("color", Color(r.Said("color"))));
                break;
            }
            case "chart":
            {
                var v = r["values"].Items.Select(x => x.Number ?? 0).ToList();
                var max = Math.Max(r.D("max") ?? 0, v.Count > 0 ? v.Max() : 0);
                if (max > 0) yield return J.Obj(("type", "TextBlock"), ("text", string.Concat(v.Select(x => "▁▂▃▄▅▆▇█"[(int)Math.Clamp(x / max * 7, 0, 7)]))), ("size", "Large"), ("color", Color(r.Said("color"))));
                break;
            }
            case "check":
                yield return J.Obj(("type", "ActionSet"), ("actions", J.Arr(J.Obj(("type", "Action.Execute"), ("title", $"{(r.B("checked") ? "☑" : "☐")} {r.S("text")}"), ("verb", "tick"), ("data", J.Obj(("row", n.Id), ("checked", !r.B("checked"))))))));
                break;
            case "button":
                yield return J.Obj(("type", "ActionSet"), ("actions", J.Arr(r.Said("link") is { } link ? J.Obj(("type", "Action.OpenUrl"), ("title", r.S("label")), ("url", link)) : J.Obj(("type", "Action.Execute"), ("title", r.S("label")), ("verb", "tap"), ("data", J.Obj(("button", n.Id)))))));
                break;
            default: foreach (var c in n.Children.SelectMany(Cards)) yield return c; break;
        }
    }

    // A card reads Markdown; a widget says plain words.
    private static string Plain(string s) => System.Text.RegularExpressions.Regex.Replace(s, @"([\\*_\[\]`#])", @"\$1");
}
