using System.Collections.Concurrent;
using System.Net;
using System.Net.Http;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Beetle.App.Talk;
using Beetle.App.Ui;

namespace Beetle.App.Tests;

/// <summary>The message box: its measures, and what becomes of what is typed. The walk (Look.cs) uses it with a real mouse.</summary>
public class ComposerTests
{
    private sealed class House : HttpMessageHandler
    {
        public readonly ConcurrentQueue<J> Sent = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage q, CancellationToken ct)
        {
            var path = q.RequestUri!.AbsolutePath;
            if (q.Method == HttpMethod.Post && path == "/api/silicons/scout/chat") Sent.Enqueue(J.Parse(await q.Content!.ReadAsByteArrayAsync(ct))!);
            return new(HttpStatusCode.OK) { Content = new StringContent(path == "/api/emoji/custom" ? """{"items":[{"name":"smiling_ana","image":"https://127.0.0.1:9/ana.png"}]}""" : "{}") };
        }
    }

    private sealed class Around(House house, Core.Chat chat, ChatView view, Box box, Window w)
    {
        public (House House, Core.Chat Chat, ChatView View, Box Box) All => (house, chat, view, box);
        public T Of<T>(string id) where T : FrameworkElement => Make.Under(w).OfType<T>().First(e => AutomationProperties.GetAutomationId(e) == id);
        public Rect At(FrameworkElement e) => e.TransformToAncestor(w).TransformBounds(new Rect(e.RenderSize));
        public void Write(string text) { box.Text = text; box.CaretIndex = text.Length; w.UpdateLayout(); }
        /// <summary>Letter by letter, as the keyboard hands them to the box.</summary>
        public async Task Type(string letters, bool atOnce = false)
        {
            box.Focus();
            foreach (var c in letters)
            {
                TextCompositionManager.StartComposition(new TextComposition(InputManager.Current, box, c.ToString()));
                if (!atOnce) await Dispatcher.Yield(DispatcherPriority.Background);
            }
            await Dispatcher.Yield(DispatcherPriority.Background);
            w.UpdateLayout();
        }
        public void Press(Key key) => box.RaiseEvent(new KeyEventArgs(Keyboard.PrimaryDevice, PresentationSource.FromVisual(box)!, 0, key) { RoutedEvent = Keyboard.PreviewKeyDownEvent });
        public Window Window => w;
    }

    private static void With(Func<Around, Task> what) => Assert.True(Pc.One.On.InvokeAsync(async () =>
    {
        var house = new House();
        using var hub = new Hub(new Places(Pc.One.Folder("box-" + Guid.NewGuid().ToString("N")[..6])), new DpapiSeal(), "http://127.0.0.1:9", "test", house);
        hub.Session.Save(new SignIn("http://127.0.0.1:9", "sid-1", "c:ana"));
        var was = Here.Hub;
        var calls = Here.Calls;
        Here.Hub = hub;
        Here.Calls = new Calls(hub, new CallAudio());
        var chat = hub.Chats.Of("s:scout");
        var view = new ChatView(chat);
        var w = new Window { Width = 700, Height = 700, Title = "beetle-test", Background = Skin.Canvas, FontFamily = Skin.Font, FontSize = 15, UseLayoutRounding = true, Content = view };
        var gone = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        view.Unloaded += (_, _) => gone.TrySetResult();
        try
        {
            w.Show();
            w.Activate();
            w.UpdateLayout();
            await what(new Around(house, chat, view, Make.Under(w).OfType<Box>().First(b => AutomationProperties.GetAutomationId(b) == "composer"), w));
        }
        finally
        {
            view.Close();
            w.Close();
            // What is in a window lets go of Beetle a moment after it closed.
            await Task.WhenAny(gone.Task, Task.Delay(3000));
            (Here.Hub, Here.Calls) = (was, calls);
        }
    }).Task.Unwrap().Wait(TimeSpan.FromSeconds(60)), "It did not end.");

    /// <summary>The rows of the picture in which the left half of the first letter has ink: what comes next may reach into the right one.</summary>
    private static (int From, int To) Ink(Box box)
    {
        const int k = 4;
        var b = new RenderTargetBitmap((int)(box.ActualWidth * k), (int)(box.ActualHeight * k), 96 * k, 96 * k, PixelFormats.Pbgra32);
        // Where it lies in its parent is of no matter.
        var v = new DrawingVisual();
        using (var d = v.RenderOpen()) d.DrawRectangle(new VisualBrush(box) { Stretch = Stretch.None, AlignmentX = AlignmentX.Left, AlignmentY = AlignmentY.Top }, null, new(box.RenderSize));
        b.Render(v);
        int from = (int)Math.Ceiling(box.GetRectFromCharacterIndex(0).X * k), to = (int)((box.GetRectFromCharacterIndex(0).X + box.GetRectFromCharacterIndex(0, true).X) / 2 * k);
        var px = new byte[b.PixelWidth * b.PixelHeight * 4];
        b.CopyPixels(px, b.PixelWidth * 4, 0);
        var rows = Enumerable.Range(0, b.PixelHeight).Where(y => Enumerable.Range(from, Math.Max(1, to - from)).Any(x => px[(y * b.PixelWidth + x) * 4 + 3] > 128)).ToList();
        Assert.NotEmpty(rows);
        return (rows[0], rows[^1]);
    }

    [Fact]
    public void An_emoji_or_another_script_makes_no_line_taller_and_moves_no_letter() => With(a =>
    {
        var (_, _, _, box) = a.All;
        Assert.Equal(Composer.Tall_, box.ActualHeight, 2);
        a.Write("a");
        var (caret, ink) = (box.GetRectFromCharacterIndex(1), Ink(box));
        Proof.Note("the letter “a” in the message box, in quarters of a pixel", $"rows {ink.From} to {ink.To} of {box.ActualHeight * 4}; the caret {caret.Top}, {caret.Height} tall");
        foreach (var words in new[] { "a", "😋", "a😋", "नमस्ते", "aनमस्ते", "a你好", "aمرحبا", "a👩‍👩‍👧‍👦" })
        {
            a.Write(words);
            Assert.True(Math.Abs(box.ActualHeight - Composer.Tall_) < 0.01, $"“{words}” makes the box {box.ActualHeight} tall.");
            var now = box.GetRectFromCharacterIndex(words.Length);
            Assert.True(Math.Abs(now.Height - caret.Height) < 0.01 && Math.Abs(now.Top - caret.Top) < 0.01, $"With “{words}” the caret is at {now.Top}, {now.Height} tall, and not at {caret.Top}, {caret.Height}.");
            if (words[0] == 'a') Assert.True(Ink(box) == ink, $"In “{words}” the “a” is at {Ink(box)}, and not at {ink}.");
        }
        foreach (var line in new[] { "a", "a😋", "😋", "नमस्ते" })
        {
            a.Write(string.Join('\n', Enumerable.Repeat(line, 8)));
            Assert.True(Math.Abs(box.ActualHeight - (Composer.Tall_ + 7 * Composer.Line_)) < 0.01, $"Eight lines of “{line}” are {box.ActualHeight} tall.");
        }
        return Task.CompletedTask;
    });

    [Fact]
    public void All_of_the_row_has_one_height_one_corner_and_one_foot() => With(a =>
    {
        var (_, chat, _, box) = a.All;
        chat.Interface.Take(J.Obj(("version", 1), ("scope", "carbon"), ("standard", J.Parse("""{"actions":[{"id":"a","label":"Trip","icon":"airplane-tilt","place":"composer","tells":true},{"id":"b","label":"Later","place":"composer","sends":"Later"}]}""")), ("storage", J.Obj())));
        foreach (var words in new[] { "", "a", "a\nb\nc" })
        {
            a.Write(words);
            var row = Make.Under(a.Of<Border>("composer-card")).OfType<Press>().Where(p => p.IsVisible && AutomationProperties.GetAutomationId(p) != "pick").ToList();
            Assert.Equal(4, row.Count);
            foreach (var b in row)
            {
                Assert.Equal(Composer.Tall_, b.ActualHeight, 2);
                if (b.Content is TextBlock) { Assert.Equal(Composer.Tall_, b.ActualWidth, 2); Assert.Equal(20, ((TextBlock)b.Content).FontSize); }
                Assert.Equal(new CornerRadius(Composer.Corner), b.Radius);
                Assert.Equal(a.At(box).Bottom, a.At(b).Bottom, 2);
            }
            var pick = a.At(a.Of<Press>("pick"));
            Assert.Equal(a.At(box).Bottom - Composer.Tall_ / 2, pick.Top + pick.Height / 2, 2);
        }
        // The card goes around the outermost ones at the same distance everywhere: its corner is theirs and that distance.
        var card = a.Of<Border>("composer-card");
        var (outer, plus) = (a.At(card), a.At(a.Of<Press>("add")));
        Assert.Equal(outer.Bottom - plus.Bottom, plus.Left - outer.Left, 2);
        Assert.Equal(Composer.Corner + plus.Left - outer.Left - 0.5, card.CornerRadius.BottomLeft, 2);
        // The row of a voice note takes the place of the box with one line, and is the same.
        var note = Composer.Recording(() => { }, () => { }, () => { }).Row;
        a.Window.Content = note.Top();
        a.Window.UpdateLayout();
        Assert.Equal(Composer.Tall_ + 2 * (outer.Bottom - plus.Bottom), note.ActualHeight, 2);
        Assert.Equal((card.CornerRadius, card.Padding), (note.CornerRadius, note.Padding));
        var its = Make.Under(note).OfType<Press>().ToList();
        Assert.Equal(3, its.Count);
        Assert.All(its, b => Assert.Equal((Composer.Tall_, new CornerRadius(Composer.Corner)), (Math.Round(b.ActualHeight, 2), b.Radius)));
        return Task.CompletedTask;
    });

    [Fact]
    public void The_name_of_an_emoji_becomes_it_and_undo_brings_the_name_back() => With(async a =>
    {
        var (house, chat, _, box) = a.All;
        await a.Type("Hi :smil");
        Assert.Contains(chat.Suggestions, s => s is { Id: "😄", Title: ":smile:" });
        // Their own comes first, once Beetle said which there are.
        for (var i = 0; i < 100 && chat.Suggestions[0].Image is null; i++) await Task.Delay(30);
        Assert.Equal(":smiling_ana:", chat.Suggestions[0].Id);
        a.Window.UpdateLayout();
        Assert.True(a.Of<EmojiStrip>("emoji-strip").IsVisible);
        await a.Type("e:");
        Assert.Equal("Hi 😄", box.Text);
        Assert.Equal(box.Text.Length, box.CaretIndex);
        Assert.False(a.Of<EmojiStrip>("emoji-strip").IsVisible);
        Assert.True(box.Undo());
        Assert.Equal("Hi :smile:", box.Text);
        Assert.Equal("Hi :smile:", chat.Input);
        // What comes so fast that the box had no time for it in between is not lost.
        a.Write("");
        await a.Type("So :tada: now", true);
        Assert.Equal(("So 🎉 now", "So 🎉 now", 9), (box.Text, chat.Input, box.CaretIndex));
        // Return with the list closed sends, also right after a name.
        a.Write("");
        await a.Type("Hi :smil");
        a.Press(Key.Escape);
        Assert.Empty(chat.Suggestions);
        await a.Type("e");
        Assert.Empty(chat.Suggestions);
        a.Press(Key.Enter);
        for (var i = 0; i < 100 && house.Sent.IsEmpty; i++) await Task.Delay(30);
        Assert.Equal("Hi :smile", Assert.Single(house.Sent).S("text"));
        Assert.Equal("", box.Text);
        // With the list open it takes the first.
        await a.Type(":tad");
        a.Press(Key.Tab);
        Assert.Equal("🎉 ", box.Text);
        // They stand in a row above the box, which stays where it is; the arrows to the sides go along it.
        a.Write("");
        var before = a.At(box);
        await a.Type(":party");
        Assert.Equal(before, a.At(box));
        var (strip, second) = (a.At(a.Of<EmojiStrip>("emoji-strip")), chat.Suggestions[1].Id);
        Assert.True(strip.Bottom <= before.Top && strip.Height < 80);
        a.Press(Key.Right);
        a.Press(Key.Right);
        a.Press(Key.Left);
        a.Press(Key.Enter);
        Assert.Equal(second + " ", box.Text);
        a.Write("");
        // Nothing is listed while something is selected.
        await a.Type(":smil");
        Assert.NotEmpty(chat.Suggestions);
        box.Select(0, 1);
        Assert.Empty(chat.Suggestions);
    });

    [Fact]
    public void The_picker_has_what_is_there_and_opens_where_it_was_left() => With(a =>
    {
        Kinds K(string id) => new(id, id, _ => new TextBlock { Text = "all of " + id });
        var by = a.Of<Press>("pick");
        string Shown(Popup p) => string.Join(' ', Make.Under(p.Child).OfType<TextBlock>().Select(Make.WordsOf));
        void Then(Popup p, Action<Popup> what) { p.Child.UpdateLayout(); what(p); p.IsOpen = false; }
        Kinds[] all = [K("emoji"), K("gif"), K("sticker")];
        Then(Pickers.Open(by, all, "gif")!, p => Assert.Equal("emoji gif sticker all of gif", Shown(p)));
        Then(Pickers.Open(by, all)!, p =>
        {
            Assert.Equal("emoji gif sticker all of gif", Shown(p));
            Make.Under(p.Child).OfType<Press>().First(b => AutomationProperties.GetAutomationId(b) == "pick-sticker").RaiseEvent(new RoutedEventArgs(ButtonBase.ClickEvent));
            p.Child.UpdateLayout();
            Assert.Equal("emoji gif sticker all of sticker", Shown(p));
        });
        // Where Beetle has only one of them, there is nothing to choose, and what was left stays for the others.
        Then(Pickers.Open(by, [K("emoji")])!, p => Assert.Equal("all of emoji", Shown(p)));
        Then(Pickers.Open(by, all)!, p => Assert.Equal("emoji gif sticker all of sticker", Shown(p)));
        Assert.Null(Pickers.Open(by, []));
        return Task.CompletedTask;
    });
}
