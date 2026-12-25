using System.Reflection;
using System.Text.RegularExpressions;
using System.Windows.Documents;
using Markdig;
using Markdig.Extensions.Tables;
using MdTable = Markdig.Extensions.Tables.Table;
using MdRow = Markdig.Extensions.Tables.TableRow;
using MdCell = Markdig.Extensions.Tables.TableCell;
using Markdig.Extensions.TaskLists;
using Markdig.Syntax;
using Markdig.Syntax.Inlines;
using MdInline = Markdig.Syntax.Inlines.Inline;
using WpfInlines = System.Windows.Documents.InlineCollection;

namespace Beetle.App.Ui;

/// <summary>How a message's words are drawn.</summary>
public sealed record RichHow(Brush Ink, bool Marked, bool OnColour = false, double Size = 15.5)
{
    public Func<string, string?> Name { get; init; } = _ => null;
    public Action<string>? Person { get; init; }
    public Action<string> Follow { get; init; } = Talk.Opening.Link;
    public IReadOnlyDictionary<string, string> Emojis { get; init; } = new Dictionary<string, string>();
    /// <summary>Words to mark, from a search.</summary>
    public string? Find { get; init; }
}

/// <summary>A message's words: Markdown as a silicon writes it, or plain words with their links, names and emoji.</summary>
public static partial class Rich
{
    private static readonly MarkdownPipeline Pipe = new MarkdownPipelineBuilder().UseEmphasisExtras(Markdig.Extensions.EmphasisExtras.EmphasisExtraOptions.Strikethrough).UseAutoLinks().UsePipeTables().UseTaskLists().DisableHtml().Build();

    [GeneratedRegex(@"@(?<who>(?:si|c):[a-z0-9][a-z0-9_-]*)|(?<url>https?://[^\s<>""']+)|:(?<emoji>[a-z0-9_+-]{2,40}):", RegexOptions.IgnoreCase)]
    private static partial Regex Special();

    public static FrameworkElement Make(string text, RichHow how)
    {
        if (!how.Marked) return Block(how, l => Words(l, text.TrimEnd(), how, true));
        MarkdownDocument doc;
        try { doc = Markdown.Parse(text, Pipe); } catch (Exception e) when (e is ArgumentException or InvalidOperationException) { return Block(how, l => Words(l, text, how, true)); }
        var blocks = doc.Select(b => Of(b, how)).OfType<UIElement>().ToList();
        return blocks.Count switch { 0 => Block(how, l => Words(l, text, how, true)), 1 => (FrameworkElement)blocks[0], _ => Col(8, [.. blocks]) };
    }

    private static TextBlock Block(RichHow how, Action<WpfInlines> fill, double? size = null, System.Windows.FontWeight? weight = null)
    {
        var t = new Selectable { FontFamily = Skin.Font, FontSize = size ?? how.Size, Foreground = how.Ink, TextWrapping = TextWrapping.Wrap, FontWeight = weight ?? FontWeights.Normal, LineHeight = Math.Round((size ?? how.Size) * 1.4) };
        fill(t.Inlines);
        return t;
    }

    private static UIElement? Of(Markdig.Syntax.Block b, RichHow how)
    {
        switch (b)
        {
            case HeadingBlock h: return Block(how, l => Add(l, h.Inline, how), h.Level switch { 1 => how.Size + 5, 2 => how.Size + 3, 3 => how.Size + 1.5, _ => how.Size }, FontWeights.SemiBold).Pad(0, 2, 0, 0);
            case ParagraphBlock p: return Block(how, l => Add(l, p.Inline, how));
            case CodeBlock c: return Code(c.Lines.ToString(), (c as FencedCodeBlock)?.Info, how);
            case QuoteBlock q:
                return new Border { BorderThickness = new(3, 0, 0, 0), BorderBrush = how.OnColour ? Skin.B(0xffffff, 0.5) : Skin.LineStrong, Padding = new(10, 1, 0, 1), Child = Col(6, [.. q.Select(x => Of(x, how))]) };
            case ListBlock l:
                var n = l.IsOrdered && int.TryParse(l.OrderedStart, out var s) ? s : 1;
                return Col(l.IsLoose ? 7 : 3, [.. l.OfType<ListItemBlock>().Select(i =>
                {
                    var task = (i.FirstOrDefault() as ParagraphBlock)?.Inline?.FirstChild as TaskList;
                    UIElement mark = task is not null ? Icon(task.Checked ? "check-square" : "square", how.Size, how.Ink).Pad(0, 3, 0, 0).Top() : new TextBlock { Text = l.IsOrdered ? $"{n++}." : "•", FontFamily = Skin.Font, FontSize = how.Size, Foreground = how.Ink, Opacity = 0.75, LineHeight = Math.Round(how.Size * 1.4), MinWidth = l.IsOrdered ? 18 : 10 };
                    return (UIElement)Row(6, mark, Col(3, [.. i.Select(x => Of(x, how))]).Grow());
                })]).Pad(2, 0, 0, 0);
            case ThematicBreakBlock: return new Border { Height = 1, Background = how.OnColour ? Skin.B(0xffffff, 0.4) : Skin.LineStrong, Margin = new(0, 4, 0, 4) };
            case MdTable t: return TableOf(t, how);
            case LinkReferenceDefinitionGroup: return null;
            case LeafBlock { Lines.Count: > 0 } x: return Block(how, l => Words(l, x.Lines.ToString(), how, true));
            case ContainerBlock x: return Col(6, [.. x.Select(y => Of(y, how))]);
            default: return null;
        }
    }

    private static UIElement TableOf(MdTable t, RichHow how)
    {
        var g = new Grid();
        var cols = t.OfType<MdRow>().Max(r => r.Count);
        for (var i = 0; i < cols; i++) g.ColumnDefinitions.Add(new() { Width = GridLength.Auto, MaxWidth = 340 });
        var y = 0;
        foreach (var r in t.OfType<MdRow>())
        {
            g.RowDefinitions.Add(new() { Height = GridLength.Auto });
            for (var x = 0; x < r.Count; x++)
            {
                var cell = Block(how, l => { foreach (var p in ((MdCell)r[x]).OfType<LeafBlock>()) Add(l, p.Inline, how); }, 14, r.IsHeader ? FontWeights.SemiBold : null);
                var b = new Border { Child = cell, Padding = new(9, 5, 9, 5), BorderBrush = Skin.LineStrong, BorderThickness = new(x == 0 ? 0 : 1, y == 0 ? 0 : 1, 0, 0) };
                Grid.SetRow(b, y);
                Grid.SetColumn(b, x);
                g.Children.Add(b);
            }
            y++;
        }
        var s = new ScrollViewer { HorizontalScrollBarVisibility = ScrollBarVisibility.Auto, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled, Content = Round(g, null, 8, null, Skin.LineStrong).Left(), Focusable = false };
        PassWheel(s);
        return s;
    }

    /// <summary>What scrolls sideways lets the wheel through to the thread.</summary>
    public static void PassWheel(ScrollViewer s) => s.PreviewMouseWheel += (_, e) =>
    {
        if (Keyboard.Modifiers.HasFlag(ModifierKeys.Shift)) { s.ScrollToHorizontalOffset(s.HorizontalOffset - e.Delta); e.Handled = true; return; }
        e.Handled = true;
        (VisualTreeHelper.GetParent(s) as UIElement)?.RaiseEvent(new MouseWheelEventArgs(e.MouseDevice, e.Timestamp, e.Delta) { RoutedEvent = UIElement.MouseWheelEvent });
    };

    public static FrameworkElement Code(string code, string? language = null, RichHow? how = null)
    {
        code = code.TrimEnd('\n', '\r');
        var t = new Selectable { Text = code, FontFamily = Skin.Mono, FontSize = 13, Foreground = Skin.Ink, LineHeight = 19 };
        var s = new ScrollViewer { Content = t, HorizontalScrollBarVisibility = ScrollBarVisibility.Auto, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled, Padding = new(11, 9, 34, 9), Focusable = false };
        PassWheel(s);
        var copy = IconBtn("copy", "Copy", null, 26, Skin.Soft).At(HorizontalAlignment.Right, VerticalAlignment.Top).Pad(0, 4, 4, 0);
        copy.Click += (_, _) => { Pasteboard.Put(code); copy.Content = Icon("check", 14, Skin.Good); };
        return Round(Fill(new Grid(), [s, copy]), Skin.B(how?.OnColour == true ? 0xffffff : 0xF7F7F8), 9, null, how?.OnColour == true ? null : Skin.Line);
    }

    private static void Add(WpfInlines to, ContainerInline? from, RichHow how)
    {
        if (from is null) return;
        foreach (var i in from) One(to, i, how);
    }

    private static void One(WpfInlines to, MdInline i, RichHow how)
    {
        switch (i)
        {
            case LiteralInline l: Words(to, l.Content.ToString(), how, false); break;
            case EmphasisInline e:
                var span = new Span();
                if (e.DelimiterChar == '~') span.TextDecorations = TextDecorations.Strikethrough;
                else if (e.DelimiterCount >= 2) span.FontWeight = FontWeights.SemiBold;
                else span.FontStyle = FontStyles.Italic;
                Add(span.Inlines, e, how);
                to.Add(span);
                break;
            case CodeInline c: to.Add(new Run(c.Content) { FontFamily = Skin.Mono, FontSize = how.Size - 1.5, Background = how.OnColour ? Skin.B(0xffffff, 0.2) : Skin.B(0x000000, 0.055) }); break;
            case LinkInline l:
                var words = new Span();
                Add(words.Inlines, l, how);
                if (words.Inlines.Count == 0) words.Inlines.Add(new Run(l.IsImage ? "Picture" : l.Url ?? ""));
                to.Add(LinkTo(words, l.Url ?? "", how));
                break;
            case AutolinkInline a: to.Add(LinkTo(new Run(a.Url), a.IsEmail ? "mailto:" + a.Url : a.Url, how)); break;
            case LineBreakInline: to.Add(new LineBreak()); break;
            case TaskList: break;
            case HtmlEntityInline h: Words(to, h.Transcoded.ToString(), how, false); break;
            case HtmlInline h: to.Add(new Run(h.Tag)); break;
            case ContainerInline c: Add(to, c, how); break;
            default: to.Add(new Run(i.ToString())); break;
        }
    }

    private static System.Windows.Documents.Inline LinkTo(System.Windows.Documents.Inline words, string url, RichHow how)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme is not ("https" or "http" or "mailto" or "tel")) return words;
        var l = new Hyperlink(words) { Foreground = how.OnColour ? Skin.White : Skin.Accent, Cursor = Cursors.Hand, ToolTip = url, Tag = url, TextDecorations = how.OnColour ? TextDecorations.Underline : null };
        l.Click += (_, _) => how.Follow(url);
        return l;
    }

    private static void Words(WpfInlines to, string text, RichHow how, bool links)
    {
        var at = 0;
        foreach (Match m in Special().Matches(text))
        {
            System.Windows.Documents.Inline? made = null;
            var end = m.Index + m.Length;
            if (m.Groups["who"] is { Success: true } w)
            {
                var id = w.Value.ToLowerInvariant();
                var name = how.Name(id);
                var run = new Run("@" + (name ?? w.Value)) { FontWeight = FontWeights.Medium, Foreground = how.OnColour ? Skin.White : Skin.Accent, ToolTip = id };
                if (how.Person is { } go && name is not null) { run.Cursor = Cursors.Hand; run.MouseLeftButtonUp += (_, _) => go(id); }
                made = run;
            }
            else if (m.Groups["emoji"] is { Success: true } c) { if (how.Emojis.TryGetValue(c.Value, out var image)) made = Emoji.In(c.Value, how.Size, image); }
            else if (links)
            {
                var url = m.Value.TrimEnd('.', ',', ';', ':', '!', '?', ')', ']', '}', '*');
                if (url.EndsWith("/", StringComparison.Ordinal) || url.Count(ch => ch == '(') > url.Count(ch => ch == ')')) url = m.Value.TrimEnd('.', ',', ';', ':', '!', '?');
                end = m.Index + url.Length;
                made = LinkTo(new Run(url), url, how);
            }
            if (made is null) continue;
            Plain(to, text[at..m.Index], how);
            to.Add(made);
            at = end;
        }
        Plain(to, text[at..], how);
    }

    private static void Plain(WpfInlines to, string text, RichHow how)
    {
        if (text.Length == 0) return;
        foreach (var (s, emoji) in Emoji.Split(text))
        {
            if (emoji) { to.Add(Emoji.In(s, how.Size)); continue; }
            if (how.Find is not { Length: > 0 } f) { to.Add(new Run(s)); continue; }
            var at = 0;
            while (s.IndexOf(f, at, StringComparison.CurrentCultureIgnoreCase) is >= 0 and var i) { to.Add(new Run(s[at..i])); to.Add(new Run(s.Substring(i, Math.Min(f.Length, s.Length - i))) { Background = Skin.B(0xFFE58A) }); at = Math.Min(s.Length, i + f.Length); }
            to.Add(new Run(s[at..]));
        }
    }
}

/// <summary>
/// Words that can be selected with the pointer and copied. WPF has this inside for its own editors only, so it is
/// reached by name; where that does not work the words are still shown.
/// </summary>
public sealed class Selectable : TextBlock
{
    private const BindingFlags Inside = BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public;
    private static readonly Type? Editor = Type.GetType("System.Windows.Documents.TextEditor, PresentationFramework");
    private static readonly bool Can;
    private readonly object? _editor;

    static Selectable()
    {
        FocusableProperty.OverrideMetadata(typeof(Selectable), new FrameworkPropertyMetadata(true));
        FocusVisualStyleProperty.OverrideMetadata(typeof(Selectable), new FrameworkPropertyMetadata(null));
        try
        {
            Editor?.GetMethod("RegisterCommandHandlers", BindingFlags.Static | BindingFlags.NonPublic, null, [typeof(Type), typeof(bool), typeof(bool), typeof(bool)], null)!.Invoke(null, [typeof(Selectable), true, true, true]);
            Can = Editor is not null;
        }
        catch (Exception e) when (e is TargetInvocationException or NullReferenceException or ArgumentException) { }
    }

    public Selectable()
    {
        KeyboardNavigation.SetIsTabStop(this, false);
        if (!Can) return;
        try
        {
            var container = typeof(TextBlock).GetProperty("TextContainer", Inside)!.GetValue(this)!;
            _editor = Activator.CreateInstance(Editor!, Inside | BindingFlags.CreateInstance, null, [container, this, false], null)!;
            Editor!.GetProperty("IsReadOnly", Inside)!.SetValue(_editor, true);
            Editor.GetProperty("TextView", Inside)!.SetValue(_editor, Type.GetType("System.Windows.Documents.ITextContainer, PresentationFramework")!.GetProperty("TextView")!.GetValue(container));
        }
        catch (Exception e) when (e is TargetInvocationException or NullReferenceException or ArgumentException or MissingMethodException) { _editor = null; }
    }

    private TextSelection? Picked { get { try { return Editor?.GetProperty("Selection", Inside)?.GetValue(_editor) as TextSelection; } catch (Exception e) when (e is TargetInvocationException or TargetException) { return null; } } }
    /// <summary>What is selected now.</summary>
    public string Chosen => _editor is null ? "" : Picked?.Text ?? "";
    public bool Works => _editor is not null;
}

/// <summary>Addresses, opened in the browser. Never a file or a program.</summary>
public static class Web
{
    public static void Open(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme is not ("https" or "http" or "mailto" or "tel")) return;
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true }); } catch (Exception e) when (e is System.ComponentModel.Win32Exception or InvalidOperationException) { Say.Line("Nothing on this PC opens that link."); }
    }
}

/// <summary>The clipboard, which other apps can hold on to for a moment.</summary>
public static class Pasteboard
{
    public static bool Put(string text)
    {
        for (var i = 0; i < 6; i++) { try { Clipboard.SetDataObject(text, true); return true; } catch (System.Runtime.InteropServices.COMException) { Thread.Sleep(30); } }
        Say.Line("Couldn’t copy. Try again.");
        return false;
    }
    public static T? Try<T>(Func<T> what) { for (var i = 0; i < 5; i++) { try { return what(); } catch (System.Runtime.InteropServices.COMException) { Thread.Sleep(25); } } return default; }
}
