using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Media;
using Beetle.App.Ui;
using Beetle.App.Views;
using Town = Beetle.Core.Tests.Town;

namespace Beetle.App.Tests;

/// <summary>What Beetle's window wears on a day that is celebrated, with the real pictures.</summary>
[Faults]
public class WornTests : InTown
{
    private static J O(params (string, J?)[] x) => J.Obj(x);
    private static J Pic(string name, int w, int h) => O(("png", $"/celebrate/{name}.png?v=1"), ("width", w), ("height", h));
    private static J A(string name, string title, string moves, J press) => O(("day", "2027-10-29"), ("again_in", 3600),
        ("look", O(("pictures", O(("garland", Pic($"{name}-garland", 640, 24)), ("charm", Pic($"{name}-charm", 40, 40)))), ("title", title), ("opening", O(("words", title), ("moves", moves), ("shapes", J.Texts(["glow", "dot", "petal", "heart"])), ("colours", J.Texts(["#f4b43a", "#f08a2c"])))))),
        ("place", J.Arr(O(("kind", "celebration"), ("id", name), ("title", $"{title}, Ana"), ("picture", Pic($"{name}-scene", 320, 180)), ("alt", "What is on it"), ("press", press)))));
    private static readonly J Lamps = A("diwali", "Happy Diwali", "rise", J.Null),
        Cake = A("birthday", "Happy birthday", "burst", O(("picture", Pic("birthday-pressed", 320, 180)), ("alt", "The candles are out"), ("label", "Blow out the candles")));

    private static void Is(Town t, Func<J> what)
    {
        t.B.On("GET", "/api/today*", _ => what())
            .On("GET", "/celebrate/*", a => File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "fixtures", "celebrate", a.Path.Split('/')[^1].Split('?')[0])))
            .On("POST", "/api/today/close*", O(("day", "2027-10-29"), ("again_in", 3600), ("look", J.Null), ("place", J.Arr())));
    }
    /// <summary>Somebody looks, whatever else is in front on the computer the tests run on.</summary>
    private static void Looks() { Here.Hub.Foreground = true; Here.Hub.Today.Looks(true); }
    private static double Top(FrameworkElement e, Window w) => Math.Round(e.TransformToAncestor((Visual)w.Content).Transform(new()).Y);

    [Fact]
    public void The_first_page_has_the_picture_and_what_is_below_never_moves() => With([Ana], async a =>
    {
        var s = a.Shell;
        await Until(() => Find<Press>(s, "welcome-chats") is not null, "the first page");
        s.UpdateLayout();
        Looks();
        await Until(() => Here.Hub.Today.Known, "the day");
        // (However long that took: the next time somebody comes to the page it is there.)
        var before = Top(Find<Press>(s, "welcome-chats")!, s);
        s.Go("");
        await Until(() => Find<Image>(s, "today-picture") is not null, "the picture");
        await Task.Delay(700);
        s.UpdateLayout();
        Assert.Equal(before, Top(Find<Press>(s, "welcome-chats")!, s));
        var picture = Find<Image>(s, "today-picture")!;
        Assert.Equal((320, 180, "What is on it"), (picture.ActualWidth, picture.ActualHeight, AutomationProperties.GetName(picture)));
        Assert.Contains("Happy Diwali, Ana", Words(s));
        Assert.DoesNotContain(Words(s), w => w.StartsWith("Hello, ", StringComparison.Ordinal));
        // The picture says it, so the list needn't.
        Assert.Null(Find<TextBlock>(s, "hello"));
        // The beetle stands in the middle of what it wears.
        var charm = Find<Press>(s, "charm")!;
        var at = charm.TransformToAncestor((Visual)s.Content).Transform(new());
        Assert.Equal((8, 40, 40), (Math.Round(at.X), charm.ActualWidth, charm.ActualHeight));
        Proof.Keep(s, "worn-first");
        await Small(a, "worn-first-small");

        // Over a chat there is nothing of it, and what the beetle wears leads back to the picture.
        s.OpenChat("s:scout");
        await Until(() => Find<Box>(s, "composer") is not null, "the chat");
        Assert.Null(Find<Image>(s, "today-picture"));
        Proof.Keep(s, "worn-chat");
        Press(Find<Press>(s, "charm")!);
        await Until(() => Find<Image>(s, "today-picture") is not null, "the picture again");

        Press(Find<Press>(s, "today-close")!);
        await Until(() => Words(s).Any(w => w.StartsWith("Hello, ", StringComparison.Ordinal)), "the page of every day");
        Assert.Null(Find<Press>(s, "charm"));
        Assert.Equal(before, Top(Find<Press>(s, "welcome-chats")!, s));
        await Until(() => a.Town.Of("/api/today/close").Any(), "that Beetle was told");
    }, t => Is(t, () => Lamps));

    [Fact]
    public void With_a_chat_open_the_list_says_it_for_a_moment() => With([Ana], async a =>
    {
        var s = a.Shell;
        await Until(() => Words(s).Contains("Scout at home"), "the chats");
        s.OpenChat("s:scout");
        await Until(() => Find<Box>(s, "composer") is not null, "the chat");
        Looks();
        await Until(() => Find<TextBlock>(s, "hello") is not null, "the greeting");
        await Task.Delay(500);
        Proof.Keep(s, "worn-opening");
        // The picture comes: it goes at once.
        s.Go("");
        await Until(() => Find<Image>(s, "today-picture") is not null, "the picture");
        Assert.Null(Find<TextBlock>(s, "hello"));
        Press(Find<Press>(s, "today-press")!);
        s.UpdateLayout();
        Assert.Equal("The candles are out", AutomationProperties.GetName(Find<Image>(s, "today-picture")!));
        await Task.Delay(600);
        Proof.Keep(s, "worn-candles");
    }, t => Is(t, () => Cake));

    [Fact]
    public void An_organizations_logo_wears_nothing() => With([Work], async a =>
    {
        await Until(() => Words(a.Shell).Contains("Scout at work"), "the chats");
        Looks();
        await Until(() => Here.Hub.Today.Look is not null, "the day");
        await Task.Delay(600);
        Assert.Null(Find<Press>(a.Shell, "charm"));
        Assert.Null(Find<TextBlock>(a.Shell, "hello"));
        Assert.Contains("Acme", Words(a.Shell));
        Proof.Keep(a.Shell, "worn-org");
    }, t => Is(t, () => Lamps));

    [Fact]
    public void Settings_have_the_choice_and_the_birthday() => With([Ana], async a =>
    {
        a.Shell.Go("settings/general");
        Press(await Comes<Press>(a, "birthday-add"));
        Press(await Comes<Press>(a, "birthday-save"));
        await Until(() => Words(a.Shell).Any(w => w.Contains("your day", StringComparison.Ordinal)), "the birthday");
        Assert.Equal("{\"day\":\"01-01\"}", a.Town.Of("/api/celebrations").Last().Body.ToString());
        Assert.Null(Find<Press>(a.Shell, "birthday-save"));
        Proof.Keep(a.Shell, "worn-settings");
        await Small(a, "worn-settings-small");
    }, t =>
    {
        J Now(string? day) => O(("title", "Celebrations"), ("show", "here"), ("choices", J.Arr(O(("id", "here"), ("title", "Where I am"), ("text", "New Year, and the festivals and national days of the country your device’s time zone is in.")), O(("id", "off"), ("title", "Off"), ("text", "None.")))),
            ("birthday", O(("title", "Celebrate my birthday"), ("on", true), ("day", day), ("text", "On {date} it is your day."), ("change", day is null ? J.Null : O(("text", "Is the day wrong? Change it in your [Silicon Account]."), ("url", "https://accounts.test/me"))),
                ("add", day is null ? O(("text", "Tell us the day and the month, if you like."), ("button", "Add it"), ("day", "Day"), ("month", "Month"), ("save", "Save")) : J.Null))));
        t.B.On("GET", "/api/celebrations", Now(null)).On("PUT", "/api/celebrations", x => Now(x.Body.S("day")));
    });
}
