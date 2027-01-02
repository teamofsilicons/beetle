namespace Beetle.App.Org;

/// <summary>An organization doesn't allow an app that Beetle needs. The account stays signed in and goes on by itself once it is allowed (<see cref="Repo.Blocked"/>).</summary>
public sealed class BlockedPage : BeginPage
{
    public override double Wide => 460;

    protected override void Open()
    {
        Here.Repo.MeChanged += Draw;
        Draw();
        Press other = null!;
        other = Begin.Big("Use another account", Kind.Second, () => AccountsHere.Another().Open(other, true)).Id("blocked-other");
        On.Foot(other, Begin.Big("Try again", Kind.Primary).Does(() => AccountsHere.Allowed(Here.Hub)).Id("blocked-again"));
    }

    // Which app it is can be known a moment later than that there is one.
    private void Draw()
    {
        if (Here.Repo.Blocked is null) return;
        var (title, words) = AccountMenu.Blocked(Here.Hub);
        On.Named(title);
        Box.Child = Col(18, AccountsHere.Mark(Here.Repo.Space, 64).Left(), OrgParts.Lead(words));
    }

    public override void Gone() => Here.Repo.MeChanged -= Draw;
}
