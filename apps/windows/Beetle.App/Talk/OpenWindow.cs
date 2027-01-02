using System.ComponentModel;
using System.Runtime.InteropServices;
using Beetle.App.Sys;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace Beetle.App.Talk;

/// <summary>What a document's window needs of the rest of Beetle.</summary>
public sealed record OpenHost(Api Api, Places Places)
{
    /// <summary>The account it is opened with, which it stays with when another one is in use.</summary>
    public Hub? By { get; init; }
    public Action<string> Browser { get; init; } = Web.Open;
    public Action<string> Follow { get; init; } = Opening.Link;
    /// <summary>A link to send: they choose the chat.</summary>
    public Action<string> Send { get; init; } = l => SendFiles.Link(l, Here.Hub);
    public Action SignIn { get; init; } = () => SigningIn.Again(Here.Hub);
    /// <summary>Where a file goes: the path they chose, or null.</summary>
    public Func<Window, string, string?> Where { get; init; } = (w, name) => { var d = new Microsoft.Win32.SaveFileDialog { FileName = name, Filter = "All files|*.*", OverwritePrompt = true }; return d.ShowDialog(w) == true ? d.FileName : null; };
    /// <summary>Another program of this PC, with the care a program itself needs.</summary>
    public Func<string, bool> Start { get; init; } = ChatFiles.Start;
}

/// <summary>
/// One document, open inside Beetle: a file or a folder in Briefcase, a Write document, a Calc sheet,
/// or a file from a chat. What is shown is Beetle's own viewer page; the bar above it is this window's, drawn from what
/// the page says of itself (docs/open-natively.md). Everything else in Beetle is native, but for the pages about its terms (Trust/Papers.cs).
/// </summary>
public sealed class OpenWindow : Window
{
    // One window for each document, and the same one again for the same document.
    private static readonly Dictionary<string, OpenWindow> All = [];

    /// <param name="file">The file it is, when it came in a chat: another program can have it too.</param>
    public static OpenWindow Show(OpenWhat what, OpenHost host, Attachment? file = null)
    {
        if (All.TryGetValue(Named(what, host), out var there))
        {
            if (there.WindowState == WindowState.Minimized) there.WindowState = WindowState.Normal;
            there.Activate();
            return there;
        }
        var w = All[Named(what, host)] = new OpenWindow(what, host, file);
        w.Show();
        _ = w.Fresh();
        return w;
    }

    // The same document, opened with two accounts, is two windows: what one may do in it the other may not.
    private static string Named(OpenWhat what, OpenHost host) => $"{host.Places.Account}|{what.Hash}";

    /// <summary>Signed out: nothing opened with that sign-in stays.</summary>
    public static void CloseAll(Hub of) { foreach (var w in All.Values.Where(w => w._host.By == of).ToList()) { w._sure = true; w.Close(); } }
    /// <summary>Signed in again: the one that asked opens its document anew, and the others of that account go on where they are.</summary>
    public static void Renewed(Hub? of) { foreach (var w in All.Values.Where(w => w._host.By == of).ToList()) _ = w._asked ? w.Fresh() : w.Again(); }
    public static bool Any => All.Count > 0;
    /// <summary>Beetle is about to end: the first with something not saved asks, and it does not end yet.</summary>
    public static async Task<bool> Keeps()
    {
        foreach (var w in All.Values.ToList())
        {
            if (w._sure || !await w.Unsaved() || w._gone) continue;
            w.Activate();
            w.AskFirst();
            return true;
        }
        return false;
    }

    /// <summary>Whether something in it is not saved: the page says so of its own, and is asked for what is in its frames.</summary>
    private async Task<bool> Unsaved()
    {
        if (_says.Unsaved) return true;
        if (_loading || Page is not { } web) return false;
        try { return await web.ExecuteScriptAsync(OpenGate.Unsaved).WaitAsync(TimeSpan.FromSeconds(1)) == "true"; }
        catch (Exception e) when (e is TimeoutException or COMException or InvalidOperationException or ObjectDisposedException) { return false; }
    }

    private void Closes(CancelEventArgs e)
    {
        if (_sure) return;
        if (_says.Unsaved) { e.Cancel = true; AskFirst(); return; }
        if (_loading || Page is null) return;
        e.Cancel = true;
        if (!_looks) Look();
        async void Look()
        {
            _looks = true;
            var keeps = await Unsaved();
            _looks = false;
            if (_gone) return;
            if (keeps) { AskFirst(); return; }
            _sure = true;
            Close();
        }
    }
    private bool _looks;

    private readonly OpenWhat _what;
    private readonly OpenHost _host;
    private readonly Attachment? _file;
    private readonly Border _bar = new() { Background = Skin.White, BorderBrush = Skin.Line, BorderThickness = new(0, 0, 0, 1), MinHeight = 48, Padding = new(10, 6, 8, 6) };
    private readonly Border _line = new() { Background = Skin.Muted, Padding = new(14, 6, 8, 6), Visibility = Visibility.Collapsed };
    private readonly Border _over = new() { Background = Skin.White, Visibility = Visibility.Collapsed };
    private readonly Grid _stage = new();
    private readonly DispatcherTimer _lineGoes = new() { Interval = TimeSpan.FromSeconds(8) };

    private OpenVisit _visit;
    private OpenBar _says;
    private WebView2? _web;
    private TaskCompletionSource<string>? _made;
    private string? _madeName;
    private bool _loading = true, _busy, _asked, _sure, _gone;
    private int _turn, _broke;

    private OpenWindow(OpenWhat what, OpenHost host, Attachment? file)
    {
        (_what, _host, _file) = (what, host, file);
        _visit = new OpenVisit(host.Api, what);
        _says = new OpenBar { Title = what.Title };
        Title = what.Title.OrNull() ?? "Beetle";
        (Width, Height, MinWidth, MinHeight) = (960, 760, 520, 380);
        Background = Skin.White;
        FontFamily = Skin.Font;
        FontSize = 15;
        UseLayoutRounding = true;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        try { Icon = Application.Current.MainWindow?.Icon; } catch (InvalidOperationException) { }
        // A web view is always drawn over what else is in its place: beside it everything has a place of its own, and what covers it takes it away for as long.
        _stage.Children.Add(_over);
        Content = Col(0, _bar, _line, _stage.Grow());
        SourceInitialized += (_, _) => Native.Frame(this, 0xFFFFFF);
        PreviewKeyDown += (_, e) => { if (e.Key == Key.W && Keyboard.Modifiers == ModifierKeys.Control) { e.Handled = true; Close(); } };
        _lineGoes.Tick += (_, _) => { _lineGoes.Stop(); _line.Show(false); };
        Closing += (_, e) => Closes(e);
        Closed += (_, _) => { _gone = true; _turn++; _lineGoes.Stop(); All.Remove(Named(_what, _host)); Clear(); };
        Draw();
    }

    // ---------- signing the web view in, and loading the page ----------

    /// <summary>A web view nothing was in before, signed in by a ticket of its own, with the page in it.</summary>
    internal async Task Fresh()
    {
        var turn = ++_turn;
        (_asked, _sure) = (false, false);
        _says = new OpenBar { Title = _what.Title };
        _visit = new OpenVisit(_host.Api, _what);
        Clear();
        Cover(null);
        Opening_();
        try
        {
            var env = await WebParts.Ready(_host.Places.Web);
            if (turn != _turn) return;
            var web = _web = new WebView2 { DefaultBackgroundColor = System.Drawing.Color.White };
            _stage.Children.Insert(0, web.Called("Document").Id("open-page"));
            await web.EnsureCoreWebView2Async(env, WebParts.Alone(env));
            if (turn != _turn) return;
            Listen(web, web.CoreWebView2);
            await web.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(OpenGate.Bridge(_visit.Beetle));
            if (turn == _turn) await Go(turn);
        }
        catch (ApiError e) { if (turn == _turn) Wrong(e.Saying); }
        catch (Exception e) when (e is COMException or WebView2RuntimeNotFoundException or InvalidOperationException or IOException or UnauthorizedAccessException or ArgumentException) { if (turn == _turn) { WebParts.Ended(); Wrong("Windows didn’t open this here."); } }
    }

    /// <summary>One more ticket, and the page by it.</summary>
    private async Task Go(int turn)
    {
        Opening_();
        var to = await _visit.Address();
        if (turn == _turn) Page?.Navigate(to);
    }

    /// <summary>The sign-in is another one now. The page takes it by a ticket too, where it is: what is being written stays.</summary>
    private async Task Again()
    {
        if (Page is not { } web) return;
        try { await web.ExecuteScriptAsync($"fetch({J.Texts([await _visit.Ticket()])[0]}).then(() => 1, () => 0); null"); } catch (Exception e) when (e is ApiError or COMException or InvalidOperationException or ObjectDisposedException) { }
    }

    /// <summary>What is in the web view. Null before there is anything, and once its programs ended.</summary>
    private CoreWebView2? Page { get { try { return _web?.CoreWebView2; } catch (Exception e) when (e is InvalidOperationException or ObjectDisposedException) { return null; } } }

    private void Clear()
    {
        if (_web is not { } web) return;
        CoreWebView2Profile? store = null;
        try { store = Page?.Profile; } catch (Exception e) when (e is COMException or InvalidOperationException or NotImplementedException or ObjectDisposedException) { }
        _web = null;
        _made?.TrySetCanceled();
        _stage.Children.Remove(web);
        // Its store goes with it: the next one begins with nothing.
        try { store?.Delete(); } catch (Exception e) when (e is COMException or InvalidOperationException or NotImplementedException or ObjectDisposedException) { }
        try { web.Dispose(); } catch (Exception e) when (e is COMException or InvalidOperationException or ObjectDisposedException) { }
    }

    private void Listen(WebView2 view, CoreWebView2 web)
    {
        var beetle = _visit.Beetle;
        WebParts.Plain(web, beetle);
        // Said by the page itself: a frame's messages come to the frame's own event, which nobody listens to.
        web.WebMessageReceived += (_, e) =>
        {
            if (!OpenGate.Speaks(e.Source, beetle)) return;
            string said;
            try { said = e.TryGetWebMessageAsString(); } catch (ArgumentException) { return; }
            if (OpenMessage.Read(said) is { } m) Dispatcher.BeginInvoke(() => { if (_web == view) Heard(m); });
        };
        // One that was not let go anywhere ends as a failure too, and the page is still there.
        ulong went = 0;
        web.NavigationStarting += (_, e) =>
        {
            var way = OpenGate.Of(e.Uri, true, beetle);
            if (way == OpenGate.Way.Allow) { went = e.NavigationId; return; }
            e.Cancel = true;
            if (way == OpenGate.Way.Outside && e.IsUserInitiated) _host.Browser(e.Uri);
        };
        // An address that is not let in is not even asked for: Windows may send for a page while it still asks here.
        web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.Document);
        web.WebResourceRequested += (_, e) => { if (OpenGate.Of(e.Request.Uri, true, beetle) != OpenGate.Way.Allow && OpenGate.Of(e.Request.Uri, false, beetle) != OpenGate.Way.Allow) e.Response = web.Environment.CreateWebResourceResponse(null, 403, "Not here", ""); };
        web.FrameNavigationStarting += (_, e) => { if (OpenGate.Of(e.Uri, false, beetle) != OpenGate.Way.Allow) e.Cancel = true; };
        // What would have been a window of its own is the browser's.
        web.NewWindowRequested += (_, e) => { e.Handled = true; if (e.IsUserInitiated && OpenGate.Of(e.Uri, true, beetle) != OpenGate.Way.Refuse) _host.Browser(e.Uri); };
        web.NavigationCompleted += (_, e) =>
        {
            if (_web != view || e.NavigationId != went || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
            if (!e.IsSuccess) { Wrong("Beetle can’t be reached right now."); return; }
            if (_visit.Again(web.Source)) { var turn = _turn; Do(() => Go(turn)); }
            else if (OpenGate.Expired(web.Source)) Wrong("This didn’t open in time.");
        };
        web.ProcessFailed += (_, e) =>
        {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) WebParts.Ended();
            else if (e.ProcessFailedKind != CoreWebView2ProcessFailedKind.RenderProcessExited) return;
            Dispatcher.BeginInvoke(() => { if (_web != view) return; if (++_broke < 3) _ = Fresh(); else Wrong("This document stopped."); });
        };
        web.DownloadStarting += (_, e) => Comes(e, beetle);
        var was = WindowState.Normal;
        web.ContainsFullScreenElementChanged += (_, _) =>
        {
            var full = web.ContainsFullScreenElement;
            _bar.Show(!full);
            if (full) was = WindowState;
            // Taken down first: a window that is maximized already would leave the taskbar in view.
            WindowState = WindowState.Normal;
            (WindowStyle, ResizeMode) = full ? (WindowStyle.None, ResizeMode.NoResize) : (WindowStyle.SingleBorderWindow, ResizeMode.CanResize);
            WindowState = full ? WindowState.Maximized : was;
        };
    }

    /// <summary>Asks the page for something: "back", "download", "do:edit".</summary>
    internal async void Ask(string what)
    {
        if (_web is not { } view || Page is not { } web) return;
        // Edit: the page puts the caret in the text in the same turn, so the keys have to go there.
        if (what == "do:edit") view.Focus();
        try { await web.ExecuteScriptAsync(OpenGate.Ask(what)); } catch (Exception e) when (e is COMException or InvalidOperationException or ObjectDisposedException) { }
    }

    // For the walk through the app (Look.cs).
    internal bool Shown => !_loading && _says.Title.Length > 0;
    internal async Task Picture(string to) { using var f = File.Create(to); await _web!.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, f); }
    internal Task<string> Read(string script) => _web!.CoreWebView2.ExecuteScriptAsync(script);

    // ---------- what the page says ----------

    private void Heard(OpenMessage m)
    {
        switch (m)
        {
            case OpenMessage.Shows s:
                _broke = 0;
                if (!_loading && s.Bar == _says) return;
                (_says, _loading) = (s.Bar, OpenGate.Expired(Page?.Source));
                Title = _says.Title.OrNull() ?? "Beetle";
                if (!_says.Unsaved && _over.IsVisible) Cover(null);
                Draw();
                break;
            case OpenMessage.Save s: Do(() => Save(s.Url, s.Name)); break;
            case OpenMessage.External x: _host.Browser(x.Url); break;
            case OpenMessage.Share s: Send(s.Link); break;
            case OpenMessage.Picked p: Send(p.Link); Close(); break;
            case OpenMessage.Copy c: if (Pasteboard.Put(c.Text)) Tell("Copied."); break;
            case OpenMessage.Follow f: _host.Follow(f.Href); break;
            case OpenMessage.SignIn: _asked = true; _host.SignIn(); Tell("Finish in your browser. This opens again by itself.", stays: true); break;
            case OpenMessage.Close: Close(); break;
        }
    }

    private void Send(string link) { if (OpenLinks.Origin(link) is not null) _host.Send(link); }

    /// <summary>Something of this window's own, and what went wrong with it.</summary>
    private async void Do(Func<Task> what)
    {
        try { await what(); }
        catch (OperationCanceledException) { }
        catch (ApiError e) { if (_gone) return; if (_loading) Wrong(e.Saying); else Tell(e.Saying); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or COMException or InvalidOperationException) { if (!_gone) Tell(e is COMException or InvalidOperationException ? "That didn’t work. Try again." : e.Message); }
    }

    // ---------- files, onto this PC ----------

    /// <summary>The file comes down, with the app's own sign-in or out of the page that made it, and goes where they say.</summary>
    private async Task Save(string url, string name)
    {
        if (_busy) return;
        _busy = true;
        Draw();
        try
        {
            var file = await Get(url, name);
            if (_gone) return;
            if (_host.Where(this, Path.GetFileName(file)) is not { } to) return;
            await Task.Run(() => { File.Copy(file, to, true); File.Delete(file); });
            ChatFiles.FromTheWeb(to);
            Tell("Saved.", "Show it", () => ChatFiles.Reveal(to));
        }
        finally { _busy = false; if (!_gone) Draw(); }
    }

    private Task<string> Get(string url, string name) => url.StartsWith("blob:", StringComparison.OrdinalIgnoreCase) ? FromPage(url, name) : OpenFile.Fetch(_host.Api, url, name, _says.Title, Room(), n => ChatFiles.SafeName(n, null));

    private string Room() => Directory.CreateDirectory(Path.Combine(_host.Places.Files, "opened-" + Guid.NewGuid().ToString("N")[..12])).FullName;

    /// <summary>A file found inside another is only in the page: it hands it out as a download, which <see cref="Comes"/> takes.</summary>
    private async Task<string> FromPage(string url, string name)
    {
        if (Page is not { } web) throw new IOException("That file can’t be saved now.");
        (_made, _madeName) = (new(), name);
        var mine = _made.Task;
        await web.ExecuteScriptAsync($"(() => {{ const a = document.createElement('a'); a.href = {J.Texts([url])[0]}; a.download = 'file'; document.body.append(a); a.click(); a.remove(); }})(); null");
        // It begins at once or not at all; how long it takes is up to its size.
        await Task.WhenAny(mine, Task.Delay(10_000));
        if (!mine.IsCompleted && _madeName is not null) throw new IOException("That file can’t be saved now.");
        return await mine;
    }

    /// <summary>The web view was handed a file. Nothing lands on this PC without being asked for, and nothing from elsewhere.</summary>
    private void Comes(CoreWebView2DownloadStartingEventArgs e, string beetle)
    {
        var from = e.DownloadOperation.Uri;
        var blob = from.StartsWith("blob:", StringComparison.OrdinalIgnoreCase);
        e.Handled = true;
        if (blob && _madeName is { } name && _made is { } made && OpenLinks.SameOrigin(from[5..], beetle))
        {
            _madeName = null;
            var to = Path.Combine(Room(), ChatFiles.SafeName(OpenFile.Name(name, null, _says.Title), null));
            e.ResultFilePath = to;
            var it = e.DownloadOperation;
            void Look()
            {
                if (it.State == CoreWebView2DownloadState.Completed) made.TrySetResult(to);
                else if (it.State == CoreWebView2DownloadState.Interrupted) made.TrySetException(new IOException("That file can’t be saved now."));
            }
            it.StateChanged += (_, _) => Look();
            // A small one may be there already.
            Look();
            return;
        }
        var called = Path.GetFileName(e.ResultFilePath);
        e.Cancel = true;
        if (blob ? OpenLinks.SameOrigin(from[5..], beetle) : OpenLinks.SameOrigin(from, beetle)) Dispatcher.BeginInvoke(() => Do(() => Save(from, called)));
    }

    /// <summary>In another program of this PC, as before there was a viewer.</summary>
    private async Task Elsewhere()
    {
        var name = _file?.Name.OrNull() ?? OpenFile.Name(_says.Title, null);
        if (ChatFiles.IsProgram(name)) { Tell($"“{name}” is a program. Save it first if you trust who sent it."); return; }
        // The page says where its bytes are. When there is no page, a file of a chat is still where the chat has it.
        var from = _says.Download.OrNull() ?? (_file is not { } a ? null : _host.Api.Url(OpenLinks.Briefcase(a) is { } link ? $"/api/open/file?u={link.Enc()}" : a.Url).AbsoluteUri);
        if (from is null) return;
        if (_busy) return;
        _busy = true;
        Draw();
        try
        {
            var file = await Get(from, name);
            if (_gone) return;
            ChatFiles.FromTheWeb(file);
            if (ChatFiles.IsProgram(file)) Tell($"“{Path.GetFileName(file)}” is a program. Save it first if you trust who sent it.");
            else if (!_host.Start(file)) Tell("Nothing on this PC opens that kind of file.", "Show it", () => ChatFiles.Reveal(file));
        }
        finally { _busy = false; if (!_gone) Draw(); }
    }

    // ---------- the bar, and what stands in for the page ----------

    private void Opening_() { _loading = true; Draw(); }

    private void Draw()
    {
        // The button that was reached by the keyboard is reached again: Save, while it is typed on.
        var held = _bar.IsKeyboardFocusWithin && Keyboard.FocusedElement is DependencyObject o ? System.Windows.Automation.AutomationProperties.GetAutomationId(o) : "";
        var b = _says;
        var name = Text(b.Title.OrNull() ?? (_loading ? "Opening…" : "Beetle"), 14.5, null, FontWeights.Medium, false).Id("open-title").Tip(b.Title);
        name.TextTrimming = TextTrimming.CharacterEllipsis;
        var row = Row(4, b.Depth > 1 ? IconBtn("caret-left", "Back", () => Ask("back")).Id("open-back") : Icon(Skin.HasIcon(b.Icon) ? b.Icon : "file", 19, Skin.Second).Wide(34),
            Col(0, name, b.Sub.IsBlank() ? null : Tiny(b.Sub).Id("open-sub")).Grow().At(v: VerticalAlignment.Center), _loading ? new Dots().Wide(40) : null);
        if (b.Words.Count > 0)
        {
            // The page is in the middle of something: its own answers, and nothing else.
            foreach (var a in b.Words) row.Children.Add(Btn(a.Label, a.Primary ? Kind.Primary : Kind.Second, null, () => Ask(a.Press)).With(x => x.IsEnabled = !a.Disabled).Id("open-" + a.Id));
        }
        else
        {
            if (b.Edit is { } edit) row.Children.Add(IconBtn("pencil-simple", edit.Label, () => Ask(edit.Press)).With(x => x.IsEnabled = !edit.Disabled).Id("open-edit"));
            if (_busy) row.Children.Add(new Dots().Wide(34));
            else if (!_loading && b.Download.Length > 0) row.Children.Add(IconBtn("download-simple", "Download", () => Ask("download")).Id("open-download"));
            if (b.Web.Length > 0) row.Children.Add(IconBtn("arrow-bend-up-right", "Send in a chat", () => Send(b.Web)).Id("open-send"));
            if (More().Count > 0) { Press more = null!; more = IconBtn("dots-three", "More", () => Make.Menu([.. More()]).Open(more)).Id("open-more"); row.Children.Add(more); }
        }
        _bar.Child = row;
        if (held.Length > 0) this.Later(() => (Make.Under(_bar).OfType<Press>().FirstOrDefault(p => System.Windows.Automation.AutomationProperties.GetAutomationId(p) == held) ?? Make.Under(_bar).OfType<Press>().FirstOrDefault())?.Focus(), DispatcherPriority.Input);
    }

    /// <summary>The page's other actions, then the ways out of here, which are there also when the page isn't.</summary>
    internal List<object?> More()
    {
        var b = _says;
        var web = b.Web.OrNull() ?? _what.Web;
        List<object?> own = [.. b.More.Select(a => (object?)Item(a.Label, Skin.HasIcon(a.Icon) ? a.Icon : "dots-three", () => Ask(a.Press)).With(x => x.IsEnabled = !a.Disabled).Id("open-" + a.Id))];
        List<object?> out_ =
        [
            web is null ? null : Item("Copy link", "link", () => { if (Pasteboard.Put(web)) Tell("Copied."); }).Id("open-copy"),
            _file is null && b.Download.Length == 0 ? null : Item("Open with another program", "app-window", () => Do(Elsewhere)).Id("open-with"),
            web is null ? null : Item("Open in browser", "arrow-square-out", () => _host.Browser(web)).Id("open-browser"),
        ];
        out_.RemoveAll(x => x is null);
        return own.Count > 0 && out_.Count > 0 ? [.. own, new Separator(), .. out_] : [.. own, .. out_];
    }

    /// <summary>In the page's place for as long as it is there. Null: the page again.</summary>
    private void Cover(FrameworkElement? with)
    {
        _over.Child = with is null ? null : new Border { Child = with, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, MaxWidth = 420, Padding = new(28) };
        _over.Show(with is not null);
        _web?.Show(with is null);
    }

    private void Wrong(string words)
    {
        _loading = false;
        Draw();
        Cover(Col(14, Text(words, 15, Skin.Second).Middle().Id("open-wrong"), Btn("Try again", Kind.Second, null, () => { _broke = 0; _ = Fresh(); }).Middle().Id("open-again")));
    }

    private void AskFirst() => Cover(Col(16, Text("Close without saving?", 17, null, FontWeights.SemiBold).Middle(), Text("What you changed here isn’t saved.", 14.5, Skin.Second).Middle(),
        Row(8, Btn("Keep editing", Kind.Primary, null, () => { Cover(null); _web?.Focus(); }).Id("open-keep"), Btn("Close without saving", Kind.Danger, null, () => { _sure = true; Close(); }).Id("open-leave")).Middle()));

    /// <summary>A line under the bar: what is said over a web view would be behind it.</summary>
    private void Tell(string words, string? act = null, Action? go = null, bool stays = false)
    {
        var said = Text(words, 13.5, Skin.Second).Grow().At(v: VerticalAlignment.Center).Id("open-said");
        System.Windows.Automation.AutomationProperties.SetLiveSetting(said, System.Windows.Automation.AutomationLiveSetting.Polite);
        _line.Child = Row(10, said, act is null ? null : Btn(act, Kind.Quiet, null, go).Id("open-act"), IconBtn("x", "Close", () => _line.Show(false), 26, Skin.Soft));
        _line.Show(true);
        _lineGoes.Stop();
        if (!stays) _lineGoes.Start();
    }
}

/// <summary>Opening things: what Beetle can show itself comes up in a window of its own, and the rest goes where it always went.</summary>
public static class Opening
{
    private static bool _told;

    private static OpenHost Host(Hub by) => new(by.Api, by.Places) { By = by, Follow = l => Link(l, by), Send = l => SendFiles.Link(l, by), SignIn = () => SigningIn.Again(by) };

    /// <summary>A link was followed, anywhere in Beetle.</summary>
    public static void Link(string url) => Link(url, Here.Hub);
    public static void Link(string url, Hub by)
    {
        if (GroupJoin.Token(url, by.Api.Base) is { } group) { Here.Shell.Raise(); Here.Accounts.Use(by); GroupJoinSheet.Open(group); return; }
        // An invitation to an organization of this Beetle has its page here.
        if (OrgWords.PageIn(url) is { } page && Begin.Page(page) is not null && Uri.TryCreate(url, UriKind.Absolute, out var u) && u.GetLeftPart(UriPartial.Authority) == new Uri(by.Api.Base).GetLeftPart(UriPartial.Authority)) { Here.Shell.Raise(); Here.Accounts.Use(by); Here.Shell.Go(page); return; }
        Here.Do(async () => Go(by, await by.Openings.Of(url), null, () => Web.Open(url)));
    }
    /// <summary>The page of an invitation that was pasted. What has none here opens in the browser.</summary>
    public static void Page(string page, string url) { if (!Here.Shell.Begins(page)) Web.Open(url); }

    /// <summary>A file of a chat was opened. False when it is nothing Beetle can show itself.</summary>
    public static bool File(Attachment a, Action otherwise)
    {
        if (Here.Hub.Openings.Of(a) is not { } leads) return false;
        Go(Here.Hub, leads, a, otherwise);
        return true;
    }

    public static void Briefcase() => Go(Here.Hub, new Leads.Window(OpenWhat.Browse()), null, () => { });

    private static void Go(Hub by, Leads to, Attachment? file, Action otherwise)
    {
        switch (to)
        {
            case Leads.Browser b: Web.Open(b.Url); break;
            case Leads.Chat c: Here.Shell.Raise(); Here.Shell.OpenChat(c.Key, by); break;
            case Leads.Window w when WebParts.There: OpenWindow.Show(w.What, Host(by), file); break;
            case Leads.Window:
                otherwise();
                // Said once: what is missing, and where it is from.
                if (_told) return;
                _told = true;
                Say.Line("Documents open here once this PC has WebView2, a free part of Windows from Microsoft.", "Get it", () => Web.Open(WebParts.GetIt));
                break;
        }
    }
}
