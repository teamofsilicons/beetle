namespace Beetle.App.Views;

/// <summary>An account signed in on this PC. <paramref name="Pick"/>: what choosing it does.</summary>
public sealed record AccountHere(string Id, string Name, Who Face, bool Current, Action Pick);

/// <summary>
/// The accounts signed in on this PC, as the menu at the foot of the chat list shows them (FootPanel.cs): the one in use has
/// the tick. Today there is one, the person's own. Switching between several is done here and nowhere else: put them in
/// this list, each with what choosing it does. (The web's is web/accounts-here.js.)
/// </summary>
public static class AccountsHere
{
    public static IReadOnlyList<AccountHere> All() => Here.Repo.Me?.Account is { } me
        // Choosing the one in use opens what Beetle knows of it.
        ? [new(me.Id, me.Name, me.Who, true, () => Here.Shell.Go("settings/account"))]
        : [];
}
