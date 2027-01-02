using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using Beetle.App.Ui;
using Beetle.App.Views;
using FakeBeetle = Beetle.Core.Tests.FakeBeetle;
using Town = Beetle.Core.Tests.Town;

namespace Beetle.App.Tests;

/// <summary>Beetle's own window with one account or several, and a stand-in that answers each as itself.</summary>
public abstract class InTown
{
    private protected static readonly SignIn Ana = new(Town.At, "sid-ana", "c:ana") { Uuid = "u-ana" }, Work = new(Town.At, "sid-work", "c:ana.acme") { Uuid = "u-work" };

    private protected sealed class Around(Town town, Stage stage, Shell shell)
    {
        public Town Town => town;
        public Accounts Accounts => stage.Accounts;
        public Shell Shell => shell;
        public Hub Of(SignIn s) => Accounts.Find(s.AccountId)!;
        public FakeBeetle.Pipe Feed => town.Feeds[Accounts.Now.Session.Current!.AccountId];
    }

    /// <param name="who">Who is signed in, the one in use first.</param>
    /// <param name="what">What is looked at.</param>
    /// <param name="set">What Beetle answers, said before it is asked for the first time.</param>
    private protected static void With(SignIn[] who, Func<Around, Task> what, Action<Town>? set = null) => Assert.True(Pc.One.On.InvokeAsync(async () =>
    {
        using var town = new Town();
        foreach (var s in who) town.Whose[s.Sid] = s.AccountId;
        town.Lists["c:ana"] = [Town.Chat("s:scout", "Scout at home"), Town.Chat("c:bo", "Bo")];
        town.Lists["c:ana.acme"] = [Town.Chat("s:scout", "Scout at work", 3), Town.Chat("s:pebble", "Pebble", 1)];
        // Most days nothing is celebrated.
        town.B.On("GET", "/api/today*", J.Obj(("day", "2027-03-02"), ("again_in", 3600), ("look", J.Null), ("place", J.Arr())));
        Worn.Start();
        set?.Invoke(town);
        using var stage = new Stage("accounts", town.B, who);
        Here.Calls = new Calls(stage.Hub, new CallAudio());
        Here.Updates = new Updates(() => Here.Hub, 1);
        foreach (var h in stage.Accounts.All) Here.Calls.Follow(h);
        var shell = Here.Shell = new Shell();
        stage.Accounts.Leaving += _ => shell.Leave();
        stage.Accounts.Switched += App.Switched;
        stage.Accounts.Over += AccountsHere.Over;
        Here.Calls.Changed += CallWindow.Follow;
        try
        {
            shell.Show();
            if (stage.Hub.Repo.SignedIn) { stage.Accounts.Begin(); shell.SignedIn(); await stage.Hub.Repo.Load(); }
            await what(new(town, stage, shell));
        }
        finally
        {
            Here.Calls.Changed -= CallWindow.Follow;
            CallWindow.Now?.Close();
            shell.Leave();
            await Pc.Left((FrameworkElement)shell.Content, shell.Close);
        }
    }).Task.Unwrap().Wait(TimeSpan.FromSeconds(90)), "It did not end.");

    private protected static T? Find<T>(DependencyObject w, string id) where T : FrameworkElement => Make.Under(w).OfType<T>().FirstOrDefault(e => AutomationProperties.GetAutomationId(e) == id && e.IsVisible);
    private protected static List<string> Words(Window w) { w.UpdateLayout(); return Make.Under(w).OfType<TextBlock>().Where(t => t.IsVisible).Select(Make.WordsOf).ToList(); }
    private protected static void Press(FrameworkElement b) => b.RaiseEvent(new RoutedEventArgs(b is MenuItem ? MenuItem.ClickEvent : ButtonBase.ClickEvent));
    private protected static async Task Until(Func<bool> so, string what)
    {
        for (var i = 0; i < 200; i++) { if (so()) return; await Task.Delay(50); }
        Assert.Fail("It never came: " + what);
    }
    private protected static async Task<T> Comes<T>(Around a, string id) where T : FrameworkElement { await Until(() => Find<T>(a.Shell, id) is not null, id); return Find<T>(a.Shell, id)!; }
    /// <summary>A picture at the smallest size the window can have.</summary>
    private protected static async Task Small(Around a, string name)
    {
        var (w, h) = (a.Shell.Width, a.Shell.Height);
        (a.Shell.Width, a.Shell.Height) = (640, 480);
        await Task.Delay(150);
        Proof.Keep(a.Shell, name);
        (a.Shell.Width, a.Shell.Height) = (w, h);
        await Task.Delay(50);
    }
    private protected static List<MenuItem> Menu(Around a) => Find<FootPanel>(a.Shell, "foot")!.Opened!.Items.OfType<MenuItem>().ToList();
    private protected static string Name(MenuItem i) => AutomationProperties.GetName(i).OrNull() ?? i.Header as string ?? "";

    /// <summary>A menu is a window of its own, which only its own picture shows.</summary>
    private protected static void Keep(ContextMenu m, string name)
    {
        var at = new Window { Background = Skin.Canvas, Content = new Border { Width = m.ActualWidth, Height = m.ActualHeight, Background = new VisualBrush(m) { Stretch = Stretch.None } }, SizeToContent = SizeToContent.WidthAndHeight, ShowInTaskbar = false, WindowStyle = WindowStyle.None };
        at.Show();
        Proof.Keep(at, name);
        at.Close();
    }
}
