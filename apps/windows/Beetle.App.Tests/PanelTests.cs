using System.Net;
using System.Net.Http;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using Beetle.App.Talk;
using Beetle.App.Ui;

namespace Beetle.App.Tests;

/// <summary>What silicons add to a chat (docs/standard-interface.md), drawn with Beetle's own controls in a real window.</summary>
[Faults]
public class PanelTests
{
    private static List<J> Examples() => Regex.Matches(File.ReadAllText("fixtures/standard-interface.md"), "```json\n(.*?)\n```", RegexOptions.Singleline).Select(m => J.Parse(m.Groups[1].Value)!).Where(j => j.Has("panels")).ToList();

    /// <summary>Takes every tap, and keeps what was in it.</summary>
    private sealed class Taps : HttpMessageHandler
    {
        public readonly List<J> All = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage q, CancellationToken ct)
        {
            if (q.Content is { } c)
            {
                var body = J.Parse(await c.ReadAsByteArrayAsync(ct)) ?? J.Null;
                lock (All) All.Add(body);
            }
            return new(HttpStatusCode.OK) { Content = new StringContent("""{"ok":true,"told":true}""") };
        }
        public List<J> Now() { lock (All) return [.. All]; }
    }

    /// <summary>One panel of a chat, open in a window of its own.</summary>
    private sealed class Open : IDisposable
    {
        private readonly Core.Chat _chat;
        private readonly Held _held = new();
        private readonly Window _in;
        private readonly Board _board;
        private readonly string _id;
        private int _version;
        public Taps Taps { get; } = new();

        public Open(J standard, string panel)
        {
            _id = panel;
            var hub = new Hub(new Places(Path.Combine(Pc.One.Room, "panel-" + Guid.NewGuid().ToString("N")[..6])), new DpapiSeal(), "http://127.0.0.1:9", "test", Taps);
            _chat = hub.Chats.Of("s:scout");
            _board = new Board(p => new PanelFrom(_chat, p, (_, _) => { }) { Held = _held }, (_, x) => x);
            _in = new Window { Width = 460, Height = 560, Title = "beetle-test", Content = _board };
            _in.Show();
            _in.Activate();
            Take(standard);
        }

        /// <summary>As Beetle answers it, and as the chat then shows it.</summary>
        public void Take(J standard, J? storage = null)
        {
            _chat.Interface.Take(J.Obj(("version", ++_version), ("scope", "carbon"), ("readAt", _version), ("standard", standard), ("storage", storage ?? J.Obj())));
            _board.Show(_chat.Interface.Now.Panel(_id)!, "");
            Settle();
        }
        // What is new in a window is told that it is there (Loaded) a moment later, and listens from then on.
        private void Settle() { _board.UpdateLayout(); _board.Dispatcher.Invoke(() => { }, System.Windows.Threading.DispatcherPriority.ContextIdle); }
        public void Hear(string key, J value) { _chat.Interface.OnEvent(J.Obj(("type", "storage"), ("key", key), ("value", value), ("mark", 1000))); Settle(); }

        public IReadOnlyList<Node> Parts => _chat.Interface.Now.Panel(_id)!.Layout.Walk().ToList();
        public T? Find<T>(string part) where T : FrameworkElement => Make.Under(_board).OfType<T>().FirstOrDefault(e => AutomationProperties.GetAutomationId(e) == "part:" + part);
        public List<string> Words => Make.Under(_board).OfType<TextBlock>().Where(t => t.IsVisible).Select(Make.WordsOf).ToList();
        public void Press(string part) { Find<ButtonBase>(part)!.RaiseEvent(new RoutedEventArgs(ButtonBase.ClickEvent)); Settle(); }
        public void Dispose() => _in.Close();
    }

    private static void On(Action what) => Pc.One.On.Invoke(what);

    [Fact]
    public void Each_part_of_the_pages_three_examples_is_there_with_its_words()
    {
        foreach (var x in Examples())
            foreach (var panel in x["panels"].Items.Select(p => p.S("id")))
                On(() =>
                {
                    using var o = new Open(x, panel);
                    var seen = new HashSet<string>(o.Words);
                    var found = new HashSet<string>(o.Parts.Where(n => o.Find<FrameworkElement>(n.Id) is not null).Select(n => n.Id));
                    // What is behind a tab is there once that one is chosen.
                    foreach (var tabs in o.Parts.Where(n => n.Type == "tabs"))
                        for (var i = 0; i < tabs.Children.Count; i++)
                        {
                            o.Press($"{tabs.Id}:{i}");
                            seen.UnionWith(o.Words);
                            foreach (var n in tabs.Children[i].Walk().Where(n => n.Type == "list")) if (o.Find<Box>(n.Id + ":add")?.Hint == n.Raw.S("add")) found.Add(n.Id);
                        }
                    foreach (var n in o.Parts)
                    {
                        if (n.Type is "button" or "input" or "toggle" or "select" or "list" or "check") Assert.Contains(n.Id, found);
                        foreach (var field in new[] { "text", "label", "detail", "empty", "button" }) if (n.Raw.Said(field) is { } words) Assert.Contains(words, seen);
                        foreach (var l in n.Type == "tabs" ? n.Raw.Strings("labels") : []) Assert.Contains(l, seen);
                    }
                });
    }

    [Fact]
    public void An_open_panel_changes_and_keeps_what_is_being_typed()
    {
        var form = Examples()[2];
        On(() =>
        {
            using var o = new Open(form, "run");
            var note = o.Find<Box>("note")!;
            Assert.True(note.Focus());
            note.Text = "5 km, ea";
            note.CaretIndex = 4;

            // The same again: nothing is drawn anew.
            o.Take(form);
            Assert.Same(note, o.Find<Box>("note"));

            // Its silicon adds a line at the top.
            var layout = form["panels"][0]["layout"];
            layout = layout.With("children", J.Arr(layout["children"].Items.Prepend(J.Obj(("type", "text"), ("text", "Two more this week")))));
            o.Take(form.With("panels", J.Arr(form["panels"][0].With("layout", layout))));
            Assert.Contains("Two more this week", o.Words);
            var now = o.Find<Box>("note")!;
            Assert.NotSame(note, now);
            Assert.Equal(("5 km, ea", 4, true), (now.Text, now.CaretIndex, now.IsKeyboardFocused));
            // Being drawn again is not leaving the field.
            Assert.Empty(o.Taps.Now());
        });
    }

    [Fact]
    public void An_open_panel_stays_on_its_tab_and_shows_new_rows_by_itself()
    {
        var todos = Examples()[1];
        On(() =>
        {
            using var o = new Open(todos, "todos");
            Assert.Contains("Nothing left this week", o.Words);
            o.Press("when:1");
            Assert.Contains("Nothing here yet", o.Words);
            o.Hear("later", J.Arr(J.Obj(("id", "a1"), ("text", "Paint the door"))));
            Assert.Contains("Paint the door", o.Words);
            Assert.NotNull(o.Find<ButtonBase>("later:a1:remove"));

            var layout = todos["panels"][0]["layout"];
            layout = layout.With("labels", J.Texts(["Now", "Later"]));
            o.Take(todos.With("panels", J.Arr(todos["panels"][0].With("layout", layout), todos["panels"][1])), J.Obj(("later", J.Arr(J.Obj(("id", "a1"), ("text", "Paint the door"))))));
            Assert.Contains("Now", o.Words);
            Assert.Contains("Paint the door", o.Words);
        });
    }

    [Fact]
    public void A_switch_is_shown_at_once_told_and_in_the_chats_colour()
    {
        Open? o = null;
        On(() =>
        {
            o = new Open(Examples()[2], "run");
            var s = o.Find<Switch>("remind")!;
            Assert.True(s.IsChecked);
            Assert.Equal(Color.FromRgb(0x0d, 0xb8, 0x79), ((SolidColorBrush)s.Lit).Color);
            var track = (Border)s.Template.FindName("Track", s);
            Assert.Equal(Color.FromRgb(0x0d, 0xb8, 0x79), ((SolidColorBrush)track.Background).Color);
            s.IsChecked = false;
            o.Press("remind");
        });
        try
        {
            for (var i = 0; i < 100 && o!.Taps.Now().Count == 0; i++) Thread.Sleep(50);
            var told = Assert.Single(o!.Taps.Now());
            Assert.Equal(("run", "remind", false), (told.S("panel"), told.S("part"), told["value"].Flag));
            On(() => Assert.False(o.Find<Switch>("remind")!.IsChecked));
        }
        finally { On(o!.Dispose); }
    }
}
