namespace Beetle.App.Org;

/// <summary>Asking for a silicon, for who can't make one: a name and what it should do. It stands in the place of "New silicon". What is typed is there again until it was sent (Core/Org/SiliconWish.cs).</summary>
public sealed class AskPage : Page_
{
    private readonly Hub _hub = Here.Hub;
    private readonly MyOrg _org = Here.Repo.Me!.Org!;

    public AskPage() : base("Ask for a silicon", 520)
    {
        this.Id("ask-silicon");
        Form();
    }

    private void Form()
    {
        var wish = _hub.Org.Wish;
        var face = new Border { Child = new Avatar(new Who("si:new", wish.Name, null, "silicon", null, wish.Seed), 84) };
        var name = new Box { Text = wish.Name, Hint = "Scribe", FontSize = 17, MaxLength = SiliconWish.MostName }.Called("Name").Id("ask-name");
        var about = new Box { Text = wish.About, Hint = "Writes down what customers ask, every evening.", MaxLength = SiliconWish.MostAbout, AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, MinHeight = 104, VerticalContentAlignment = VerticalAlignment.Top }.Called("What should it do?").Id("ask-about");
        var wrong = new Border();
        var go = Btn("Ask", Kind.Primary).With(b => { b.MinHeight = 42; b.IsEnabled = wish.Ready; }).Id("ask-send");
        name.Changes(v => { wish.Name = v; go.IsEnabled = wish.Ready; });
        about.Changes(v => { wish.About = v; go.IsEnabled = wish.Ready; });
        go.Does(async () =>
        {
            wrong.Child = null;
            var asked = wish.Name.Trim();
            if (await wish.Send()) Sent(asked); else if (wish.Problem is { } e) wrong.Child = OrgParts.Failed(e);
        });
        Body.Child = Col(18, Text(SiliconWish.Lead(_org.Name), 15, Skin.Second),
            Row(18, Col(4, face, Btn("Another face", Kind.Quiet, "shuffle", () => { wish.Shuffle(); face.Child = new Avatar(new Who("si:new", wish.Name, null, "silicon", null, wish.Seed), 84); }).Middle()).Top(), Col(5, Small("Name"), name).Grow().At(v: VerticalAlignment.Center)),
            Col(5, Small("What should it do?"), about), wrong, go);
        name.Loaded += (_, _) => name.Focus();
    }

    /// <summary>They were asked: from here on it is in the list of silicons, until somebody answers.</summary>
    private void Sent(string name) { Head.Show(false); Body.Child = Asked_(_org, name); }

    internal static FrameworkElement Asked_(MyOrg org, string name) => Col(0, AccountsHere.Mark(new(org.Name, org.Id, org.Logo), 76).Middle(), Heading($"You asked for {name}").With(t => t.TextAlignment = TextAlignment.Center).Read().Pad(0, 18, 0, 0),
        Text(SiliconWish.Asked(org.Name), 15, Skin.Second).With(t => t.TextAlignment = TextAlignment.Center).AtMost(420).Pad(0, 7, 0, 0),
        Fill(new Wrap { Gap = 8 }, [Btn("See what you asked for", Kind.Primary, null, () => Here.Shell.Go("org/silicons")).With(b => b.MinHeight = 38).Id("asked-see"), Btn("Back to chats", Kind.Second, null, () => Here.Shell.Go("")).With(b => b.MinHeight = 38)]).Middle().Pad(0, 20, 0, 0)).Pad(0, 70, 0, 0).Id("asked-for");
}
