using Beetle.App.Sys;

namespace Beetle.App.Talk;

/// <summary>Where a message is written: words, files, a GIF, a voice note, with "/" and "@" as one types.</summary>
public sealed class Composer : Grid
{
    /// <summary>Everything on the row is as tall, and has the same corner: the buttons, the words while they are one line, and the row of a voice note.</summary>
    public const double Tall_ = 38, Corner = 14, Line_ = 22;
    // The card's corner goes around theirs. Windows draws an edge half outside of its corner.
    private const double Edge = 5, Around = Corner + Edge + 0.5, Glyph = 20;

    private readonly Core.Chat _c;
    private readonly ChatView _view;
    private readonly Box _box;
    private readonly Flex _above = Col(8), _suggest = Col(0), _extra = Row(0);
    private readonly Border _suggestBox;
    private readonly EmojiStrip _strip;
    private readonly Press _send, _plus, _voice, _smile;
    private readonly Border _modelAt = new(), _card, _recordAt = new();
    private bool _setting, _composing;
    private int _picked;
    private VoiceRecorder? _recorder;

    public Composer(ChatView view)
    {
        _view = view;
        _c = view.Chat;
        // Nine lines at most, and then it scrolls.
        const double pad = (Tall_ - Line_) / 2;
        _box = new Box { Bare = true, AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, MaxHeight = Line_ * 9 + pad * 2, MinHeight = Tall_, FontSize = 15.5, Padding = new(4, pad, 4, pad), VerticalScrollBarVisibility = ScrollBarVisibility.Auto, VerticalContentAlignment = VerticalAlignment.Center, Hint = "Message" }.Id("composer");
        // An emoji and other scripts come from other fonts, which are taller: a line is as tall with them as without.
        TextBlock.SetLineHeight(_box, Line_);
        TextBlock.SetLineStackingStrategy(_box, LineStackingStrategy.BlockLineHeight);
        SpellCheck.SetIsEnabled(_box, true);
        _box.TextChanged += (_, _) => { if (!_setting) Typed(); Buttons(); };
        _box.SelectionChanged += (_, _) => { if (!_setting) Typed(); };
        TextCompositionManager.AddPreviewTextInputStartHandler(_box, (_, e) => _composing = e.TextComposition.CompositionText.Length > 0);
        TextCompositionManager.AddPreviewTextInputUpdateHandler(_box, (_, e) => _composing = e.TextComposition.CompositionText.Length > 0);
        _box.PreviewTextInput += (_, _) => _composing = false;
        _box.PreviewKeyDown += Keys_;
        DataObject.AddPastingHandler(_box, Pasting);
        CommandManager.AddPreviewCanExecuteHandler(_box, (_, e) => { if (e.Command == ApplicationCommands.Paste && Pasteboard.Try(() => Clipboard.ContainsImage() || Clipboard.ContainsFileDropList())) { e.CanExecute = true; e.Handled = true; } });
        CommandManager.AddPreviewExecutedHandler(_box, (_, e) => { if (e.Command == ApplicationCommands.Paste && PasteFiles()) e.Handled = true; });
        _plus = Tool("plus", "Add", Add).Id("add");
        _voice = Tool("microphone", "Record a voice note", Record).Id("voice");
        _smile = IconBtn("smiley", "Emoji", () => Pick(null), 30, Skin.Second).Pad(0, 0, 2, (Tall_ - 30) / 2).Id("pick");
        _send = Go("Send", Send).Id("send");
        _suggestBox = Round(Scroll(_suggest), Skin.White, 14, new(5), Skin.Line).With(b => { b.Margin = new(0, 0, 0, 6); b.Visibility = Visibility.Collapsed; b.MaxHeight = 320; }).Id("suggestions");
        var line = Row(2, _plus.Bottom(), _extra.Bottom(), _box.Grow(), _smile.Bottom(), _modelAt.Bottom(), _voice.Bottom(), _send.Bottom());
        _card = Round(Col(0, _above, line), Skin.White, Around, new(Edge), Skin.Line).Id("composer-card");
        _strip = new(x => { _c.Pick(x); _box.Focus(); }, i => _picked = i);
        // What is offered lies over the messages, right above the box, and moves nothing.
        Children.Add(Col(0, new Above(Col(0, _suggestBox, _strip)), _recordAt, _card).With(c => { c.MaxWidth = 860; c.Margin = new(22, 0, 22, 16); }));
        _recordAt.Visibility = Visibility.Collapsed;
        InputFromChat();
        Refresh();
        _c.Changed += OnChat;
        _repo.MeChanged += Refresh;
        Unloaded += (_, _) => { _recorder?.Dispose(); _recorder = null; };
    }

    /// <summary>A button of the row.</summary>
    public static Press Tool(string icon, string tip, Action go, Brush? ink = null) => OfRow(IconBtn(icon, tip, go, Tall_).With(b => b.Content = Icon(icon, Glyph, ink ?? Skin.Second)));
    /// <summary>As tall as the row, with its corner.</summary>
    public static Press OfRow(Press b) { (b.MinHeight, b.Radius) = (Tall_, new(Corner)); b.SetResourceReference(FocusVisualStyleProperty, "FocusRow"); return b; }
    private static Press Go(string tip, Action go) => Tool("arrow-up", tip, go, Skin.White).With(b => { b.Background = Skin.Accent; b.Hover = Skin.B(0x4A72F3); b.Down = Skin.AccentStrong; });

    private void Typed()
    {
        var plain = _box.SelectionLength == 0 && !_composing;
        if (_box.Text == _c.Input && _box.CaretIndex == _c.Caret && plain == _was) return;
        _telling = true;
        try { _c.Typed(_box.Text, _box.CaretIndex, _was = plain); }
        finally { _telling = false; }
    }
    private bool _was = true, _telling;

    private readonly Repo _repo = Here.Repo;
    public void Close() { _c.Changed -= OnChat; _repo.MeChanged -= Refresh; _recorder?.Dispose(); _recorder = null; }
    public void Focus_() { _box.Focus(); _box.CaretIndex = _box.Text.Length; }

    private void OnChat(Part p)
    {
        if (p.HasFlag(Part.Input)) InputFromChat();
        if ((p & (Part.Composer | Part.Header | Part.Custom)) != 0) Refresh();
        if (p.HasFlag(Part.Suggestions)) Suggestions();
    }

    private void InputFromChat()
    {
        if (_box.Text == _c.Input && _box.CaretIndex == _c.Caret) return;
        string was = _box.Text, now = _c.Input;
        // A word that became a name or an emoji is changed alone, so that Undo brings back what was typed.
        int same = 0, end = 0;
        while (same < Math.Min(was.Length, now.Length) && was[same] == now[same]) same++;
        while (end < Math.Min(was.Length, now.Length) - same && was[^(end + 1)] == now[^(end + 1)]) end++;
        // Never half of an emoji.
        if (same > 0 && char.IsHighSurrogate(now[same - 1])) same--;
        if (end > 0 && char.IsLowSurrogate(now[^end])) end--;
        void Change() { _box.Select(same, was.Length - same - end); _box.SelectedText = now[same..^end]; }
        _setting = true;
        // While the box is still at the letter that brought it about, a change of the text would be one step with the typing for Undo.
        if (_telling) { Dispatcher.BeginInvoke(DispatcherPriority.Send, Put); return; }
        Put();

        void Put()
        {
            _setting = true;
            if (_box.Text != was && _box.Text != now)
            {
                // More was typed after the word meanwhile: that stays.
                var caret = _box.CaretIndex + now.Length - was.Length;
                if (_box.Text.StartsWith(was[..^end], StringComparison.Ordinal)) { Change(); _box.CaretIndex = Math.Clamp(caret, 0, _box.Text.Length); }
                _setting = false;
                Typed();
            }
            else
            {
                if (IsLoaded && was.Length > 0 && now.Length > 0 && _box.Text != now) Change();
                if (_box.Text != now) _box.Text = now;
                _box.CaretIndex = Math.Clamp(_c.Caret, 0, now.Length);
                _setting = false;
            }
            Buttons();
        }
    }
    private bool Can(string part) => !_c.Interface.Now.Hides(part);

    /// <summary>What is above the field: an answer, an edit, another device's draft, and the files that go with it.</summary>
    private void Refresh()
    {
        _above.Children.Clear();
        Flex Line(string icon, FrameworkElement words, Action? close, params UIElement?[] acts) => Row(8, [Icon(icon, 16, Skin.Accent), words.Grow(), .. acts, close is null ? null : IconBtn("x", "Close", close, 26, Skin.Soft)]).Pad(9, 5, 4, 0);
        if (_c.OtherDraft is { } other)
            _above.Children.Add(Line("devices", Col(0, Text("You also wrote here on another device", 13, null, FontWeights.Medium), Small(other.Preview ?? "", null, false)), null, Btn("Use that", Kind.Second, null, () => _c.Resolve(true)), Btn("Keep this", Kind.Quiet, null, () => _c.Resolve(false))));
        if (_c.Editing is { } ed) _above.Children.Add(Line("pencil-simple", Col(0, Text("Editing", 13, null, FontWeights.Medium), Small(ed.Snippet, null, false)), _c.EndEdit));
        else if (_c.Reply is { } r) _above.Children.Add(Line("arrow-bend-up-left", Col(0, Text(r.From.Label.OrNull() ?? "Answer", 13, null, FontWeights.Medium), Emoji.Line(r.Text.ReplaceLineEndings(" "), 13, Skin.Soft)), _c.CancelReply));
        if (_c.Attachments.Count > 0)
        {
            var w = new Wrap { Gap = 8, Margin = new(6, 6, 6, 0) };
            foreach (var a in _c.Attachments) w.Children.Add(Chip(a));
            _above.Children.Add(w);
        }
        if (_c.DraftIssue is { } issue) _above.Children.Add(Tiny(issue, Skin.Warn).Pad(10, 3, 0, 0));
        _extra.Children.Clear();
        var mine = _c.Interface.Now.At("composer").ToList();
        foreach (var a in mine.Take(3)) _extra.Children.Add(ChatView.ActionButton(a, () => _view.Run(a), true));
        if (mine.Count > 3) { Press more = null!; more = Tool("dots-three", "More", () => Menu([.. mine.Skip(3).Select(a => (object)Item(a.Label, Skin.HasIcon(a.Icon) ? a.Icon : null, () => _view.Run(a)))]).Open(more, true)); _extra.Children.Add(more); }
        var (names, def) = _c.Models();
        _modelAt.Child = _c is { Silicon: true, Guest: false } && names.Count > 1 && Can("model") && _c.Editing is null
            ? Choice([.. names.Select(n => (n, NiceModel(n)))], _c.Model ?? def, m => _c.Model = m).With(b => { b.Background = Skin.Clear; b.BorderThickness = new(0); OfRow(b); }).Tip("Model").Id("model") : null;
        _plus.Show(Adds().Count > 0);
        var kinds = Kinds_();
        _smile.Show(kinds.Count > 0);
        _smile.Tip(kinds.Count > 1 ? "Emoji and GIFs" : kinds.FirstOrDefault()?.Words);
        var accent = Tones.Fill(_c.Interface.Now.Theme.GetValueOrDefault("accent"));
        _send.Background = accent is { } a1 ? Skin.Of(a1) : Skin.Accent;
        _send.Hover = accent is { } a2 ? Skin.Of(Skin.Mix(a2, 0xffffff, 0.12)) : Skin.B(0x4A72F3);
        _send.Down = accent is { } a3 ? Skin.Of(Skin.Mix(a3, 0, 0.13)) : Skin.AccentStrong;
        ((TextBlock)_send.Content).Foreground = accent is { } a4 ? Skin.Of(Tones.On(a4)) : Skin.White;
        _box.Hint = _c.Silicon || !_c.Group ? $"Message {(_c.Who.IsSilicon ? _c.Title : _c.Who.FirstName)}" : "Message";
        Buttons();
    }

    public static string NiceModel(string n) => n.Length > 26 ? n[..25] + "…" : n;

    private FrameworkElement Chip(Attachment a)
    {
        var up = a.Local is { } l ? _c.Uploads.GetValueOrDefault(l) : null;
        var close = new Press { Content = Icon("x", 11, Skin.White), Background = Skin.B(0x1b1b1b, 0.75), Hover = Skin.Ink, Down = Skin.Ink, Width = 20, Height = 20, Radius = new(10), HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Margin = new(0, -6, -6, 0) }.Tip("Take out");
        close.Click += (_, _) => _c.Detach(a);
        FrameworkElement body = a.Kind is "image" or "gif"
            ? Fill(new Grid { Width = 72, Height = 72 }, [new Picture(a.Local is { } f && File.Exists(f) ? f : a.Preview.OrNull() ?? a.Url, 12, false, 200), up is null ? null : new Ring(up)])
            : a.Voice ? new AudioLine(a, false) : Media.FileCard(a, 250, up, up is not null);
        return Fill(new Grid(), [body, close]);
    }

    private void Buttons()
    {
        var has = !_box.Text.IsBlank() || _c.Attachments.Count > 0;
        _send.Show(has || _c.Editing is not null || !Can("voice"));
        _send.IsEnabled = has;
        _voice.Show(!has && _c.Editing is null && Can("voice"));
        ((TextBlock)_send.Content).Text = Skin.Glyph(_c.Editing is null ? "arrow-up" : "check");
    }

    private void Send() { _c.Send(); _view.Thread.ToEnd(); _box.Focus(); }

    // ---------- keys ----------

    private void Keys_(object s, KeyEventArgs e)
    {
        var open = _c.Suggestions.Count > 0;
        if (e.Key == Key.ImeProcessed) return;
        switch (e.Key)
        {
            case Key.Right or Key.Left when open && _c.Suggestions[0].Kind == "emoji" && Keyboard.Modifiers == ModifierKeys.None: _picked = (_picked + (e.Key == Key.Right ? 1 : _c.Suggestions.Count - 1)) % _c.Suggestions.Count; Suggestions(false); e.Handled = true; break;
            case Key.Down when open: _picked = (_picked + 1) % _c.Suggestions.Count; Suggestions(false); e.Handled = true; break;
            case Key.Up when open: _picked = (_picked + _c.Suggestions.Count - 1) % _c.Suggestions.Count; Suggestions(false); e.Handled = true; break;
            case Key.Tab or Key.Enter when open && Keyboard.Modifiers == ModifierKeys.None: _c.Pick(_c.Suggestions[Math.Clamp(_picked, 0, _c.Suggestions.Count - 1)]); _box.Focus(); e.Handled = true; break;
            case Key.Escape when open: _c.CloseSuggestions(); e.Handled = true; break;
            case Key.Enter when !Keyboard.Modifiers.HasFlag(ModifierKeys.Shift): Send(); e.Handled = true; break;
            case Key.Up when _box.Text.Length == 0 && _c.LastEditable is { } last: _c.StartEdit(last); e.Handled = true; break;
            case Key.PageUp: _view.Thread.Page(true); e.Handled = true; break;
            case Key.PageDown: _view.Thread.Page(false); e.Handled = true; break;
        }
    }

    /// <summary>Esc takes back what is half done, one thing at a time, as its own button does. What was typed stays.</summary>
    public bool Back()
    {
        if (_away is { } away) away();
        else if (_c.Editing is not null) _c.EndEdit();
        else if (_c.Reply is not null) _c.CancelReply();
        else if (_c.Attachments.Count > 0)
        {
            var (all, c) = (_c.DetachAll(), _c);
            Say.Line(all.Count == 1 ? $"{all[0].Name.OrNull() ?? "One file"} is taken out." : $"{all.Count} files are taken out.", "Undo", () => c.PutBack(all));
        }
        else return false;
        return true;
    }

    private void Suggestions(bool fresh = true)
    {
        if (fresh) _picked = 0;
        // Emoji stand in one row (EmojiStrip), everything else in lines.
        var strip = _c.Suggestions.FirstOrDefault()?.Kind == "emoji";
        _strip.Show(strip);
        _suggestBox.Show(!strip && _c.Suggestions.Count > 0);
        if (strip) { _strip.Show(_c.Suggestions, _picked, fresh); return; }
        _suggest.Children.Clear();
        for (var i = 0; i < _c.Suggestions.Count; i++)
        {
            var x = _c.Suggestions[i];
            var b = Tap(Row(10, x.Who is { } w ? new Avatar(w, 26) : Icon(x.Icon ?? "slash", 17, Skin.Second).With(t => t.Width = 26), Text(x.Title, 14.5, null, FontWeights.Medium, false), Small(x.Detail, null, false).Grow()).Pad(8, 5), () => { _c.Pick(x); _box.Focus(); }).Called(x.Title);
            if (i == _picked) { b.Background = Skin.Muted; b.Later(b.BringIntoView); }
            _suggest.Children.Add(b);
        }
    }

    // ---------- files ----------

    private void Add()
    {
        var all = Adds();
        if (Can("voice") && _c.Editing is null) all.Add(AddMenu.Line("Voice note", "Say it instead", "microphone", "blue", Record));
        Menu([.. all]).Open(_plus, true);
    }

    private List<object> Adds()
    {
        var (files, all) = (Can("attach"), new List<object>());
        void Put(bool there, string words, string about, string icon, string tone, Action go) { if (there) all.Add(AddMenu.Line(words, about, icon, tone, go)); }
        bool May(string app) => files && !_c.Guest && Here.Hub.Access.State(app) == "allowed";
        Put(files, "Photo or file", "From this PC", "image", "blue", PickFiles);
        Put(files, "Camera", "Take a photo", "camera", "coral", TakePhoto);
        Put(files && !_c.Guest && Here.Repo.Features.Briefcase, "Briefcase", "A file you keep there", "briefcase", "amber", PickBriefcase);
        Put(May("write"), "New document", "Written beside the chat", "file-text", "violet", () => Make_("write"));
        Put(May("calc"), "New sheet", "Filled in beside the chat", "table", "green", () => Make_("calc"));
        Put(Can("gif") && Here.Repo.Features.Gifs, "GIF", "Search for one", "gif", "rose", PickGif);
        Put(Can("gif") && Here.Repo.Features.Stickers, "Sticker", "From your packs, or a new one", "sticker", "orange", PickSticker);
        return all;
    }

    /// <summary>A new document or sheet: its link waits in the message, and it opens to be written in.</summary>
    private void Make_(string app) => Here.Do(async () =>
    {
        var got = await Here.Api.Post($"/api/open/suite/{app}/v1/{(app == "calc" ? "sheets" : "docs")}", J.Obj(("title", "Untitled")));
        var site = (await Here.Api.Get("/api/open/sites"))["sites"].So(app) ?? $"https://{app}.teamofsilicons.com";
        var link = $"{site}/{(app == "calc" ? "s" : "d")}/{Uri.EscapeDataString(got.S("id"))}";
        _c.AddLink(link);
        Opening.Link(link);
    });

    /// <summary>What the picker has beside each other here: what Beetle offers and the silicon's page does not hide.</summary>
    private List<Kinds> Kinds_()
    {
        var all = new List<Kinds>();
        if (Can("emoji")) all.Add(new("emoji", "Emoji", _ => Pickers.AllEmoji((e, image) => { _c.InsertText(image is null ? e : e + " "); _box.Focus(); })));
        if (Can("gif") && Here.Repo.Features.Gifs) all.Add(new("gif", "GIFs", shut => Pickers.Gifs(g => { shut(); _c.AttachGif(g); _box.Focus(); })));
        if (Can("gif") && Here.Repo.Features.Stickers) all.Add(new("sticker", "Stickers", shut => Pickers.Stickers(s => { shut(); _c.Send(s); _view.Thread.ToEnd(); _box.Focus(); },
            // One that was made waits in the picker, open at its pack.
            pack => { shut(); if (pack is null) StickerSheet.New(null, made => { Pickers.OpenAt(made); PickSticker(); }); else StickerSheet.Pack(pack); })));
        return all;
    }

    public void PickFiles()
    {
        var d = new Microsoft.Win32.OpenFileDialog { Multiselect = true, Title = "Attach files", Filter = "All files|*.*|Pictures and videos|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.heic;*.mp4;*.mov;*.webm" };
        if (d.ShowDialog(Here.Shell) == true) Attach(d.FileNames);
    }

    /// <summary>The picker, at one of its kinds or where it was left.</summary>
    public void Pick(string? at) => Pickers.Open(_smile.IsVisible ? _smile : _plus, Kinds_(), at);
    public void PickGif() => Pick("gif");
    public void PickSticker() => Pick("sticker");
    public void PickEmoji() => Pick("emoji");
    public void PickBriefcase() => BriefcaseSheet.Open(link => { _c.AddLink(link); _box.Focus(); });
    public void TakePhoto() => CameraSheet.Open(f => { _c.Attach(f, "Photo.jpg", "image/jpeg"); _box.Focus(); });

    public void Attach(IEnumerable<string> files)
    {
        foreach (var f in files)
        {
            if (Directory.Exists(f)) { Say.Line("A folder can’t be sent. Send the files in it."); continue; }
            if (File.Exists(f)) _c.Attach(f);
        }
        _box.Focus();
    }

    private void Pasting(object s, DataObjectPastingEventArgs e)
    {
        // Only plain words come in, whatever they looked like where they were copied.
        if (e.SourceDataObject.GetDataPresent(DataFormats.UnicodeText, true) && e.SourceDataObject.GetData(DataFormats.UnicodeText, true) is string t) e.DataObject = new DataObject(DataFormats.UnicodeText, t);
    }

    private bool PasteFiles()
    {
        if (Pasteboard.Try(() => Clipboard.ContainsFileDropList() ? Clipboard.GetFileDropList().Cast<string>().ToList() : null) is { Count: > 0 } files) { Attach(files); return true; }
        if (Pasteboard.Try(() => Clipboard.ContainsText()) || Pasteboard.Try(() => Clipboard.ContainsImage() ? Clipboard.GetImage() : null) is not { } image) return false;
        var file = Path.Combine(Here.Hub.Places.Files, $"Pasted {DateTime.Now:yyyy-MM-dd HH.mm.ss.fff}.png");
        var png = new System.Windows.Media.Imaging.PngBitmapEncoder { Frames = { System.Windows.Media.Imaging.BitmapFrame.Create(image) } };
        using (var f = File.Create(file)) png.Save(f);
        _c.Attach(file, "Picture.png", "image/png");
        return true;
    }

    // ---------- a voice note ----------

    /// <summary>The row while a voice note is recorded, in place of the message box and as tall.</summary>
    public static (Border Row, Border Dot, TextBlock Time, Levels Bars, Press Send) Recording(Action away, Action listen, Action send)
    {
        var (dot, time, bars, go) = (Round(null, Skin.Bad, 5).Wide(10).Tall(10), Text("0:00", 15, Skin.Ink, FontWeights.Medium), new Levels(), Go("Send", send).Id("voice-send"));
        return (Round(Row(10, Tool("trash", "Throw away", away).Counts("composer.voice_discard"), dot.At(v: VerticalAlignment.Center), time, bars.Grow(), OfRow(Btn("Listen first", Kind.Quiet, null, listen)), go), Skin.White, Around, new(Edge), Skin.Line), dot, time, bars, go);
    }

    // Throws the voice note away, while one is recorded.
    private Action? _away;

    public async void Record()
    {
        if (_recorder is not null) return;
        if (Here.Calls.Busy) { Say.Line("The microphone is your call’s until it is over."); return; }
        try { _recorder = await VoiceRecorder.Start(Here.Hub.Places.Files); }
        catch (PcProblem e) { Say.Line(e.Message, e.Settings is null ? null : "Settings", e.Settings is { } u ? () => Settings_.Open(u) : null); return; }
        Player.Stop();
        var r = _recorder;
        void End() { Here.Calls.Changed -= Called; (_recorder, _away) = (null, null); _recordAt.Child = null; _recordAt.Show(false); _card.Show(true); _box.Focus(); }
        async void Finish(bool send) { Here.Calls.Changed -= Called; var ms = r.Ms; var f = await r.Finish(); End(); if (f is null || ms < 400) return; _c.Voice(f, ms, send); if (send) _view.Thread.ToEnd(); }
        // The microphone is the call's now. What was said so far is kept, to listen to and send later.
        void Called() { if (_recorder != r) Here.Calls.Changed -= Called; else if (Here.Calls.Busy) Finish(false); }
        var (row, dot, time, bars, go) = Recording(_away = () => { r.Dispose(); End(); }, () => Finish(false), () => Finish(true));
        _recordAt.Child = row;
        Media.Every(TimeSpan.FromMilliseconds(80), time, () => { time.Text = When.Duration(r.Ms); bars.Add(r.Level); dot.Opacity = r.Ms / 500 % 2 == 0 ? 1 : 0.35; });
        r.Broke += () => Dispatcher.BeginInvoke(() => { if (_recorder == r) { Say.Line("The microphone went away."); Finish(false); } });
        _card.Show(false);
        _recordAt.Show(true);
        go.Focus();
        Here.Calls.Changed += Called;
        // One may have started while the microphone did.
        Called();
    }
}

/// <summary>How loud it is, as it goes.</summary>
public sealed class Levels : FrameworkElement
{
    private readonly List<double> _all = [];
    public void Add(double v) { _all.Add(v); if (_all.Count > 400) _all.RemoveRange(0, 100); InvalidateVisual(); }
    protected override void OnRender(DrawingContext d)
    {
        var n = (int)(ActualWidth / 5);
        var list = _all.TakeLast(n).ToList();
        for (var i = 0; i < list.Count; i++) { var h = 3 + Math.Clamp(list[i], 0, 1) * (Math.Min(30, ActualHeight) - 3); d.DrawRoundedRectangle(Skin.Accent, null, new Rect(ActualWidth - (list.Count - i) * 5, (ActualHeight - h) / 2, 3, h), 1.5, 1.5); }
    }
}
