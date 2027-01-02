namespace Beetle.App.Views;

/// <summary>What of Settings is also reached from elsewhere: signing out, and the keys.</summary>
public static class SettingsPage
{
    public static async void SignOut()
    {
        var (hub, several) = (Here.Hub, Here.Accounts.Several);
        if (!await Here.Shell.Confirm(SureWords.SignOut(SureWords.Leaves(hub, Here.Pcs.Of(hub)), hub.Repo.Space.IsOrg ? hub.Repo.Space.Name : null, several))) return;
        await Here.Accounts.SignOut(hub);
    }

    public static async void SignOutAll()
    {
        if (!await Here.Shell.Confirm(SureWords.SignOutAll(Here.Accounts.All.Aggregate(default(SureWords.Left), (sum, h) => sum + SureWords.Leaves(h, Here.Pcs.Of(h)))))) return;
        await Here.Accounts.SignOutAll();
    }

    private static readonly (string, string)[] All = [("Ctrl K", "Search"), ("Ctrl N", "New chat"), ("Ctrl Shift N", "New silicon"), ("Alt ↑  Alt ↓", "Previous or next chat"), ("Ctrl 1 … 9", "One of the first nine chats"), ("Ctrl F", "Search this chat"), ("Ctrl I", "About this chat"),
        ("Enter", "Send"), ("Shift Enter", "New line"), ("↑ in an empty message", "Edit your last one"), ("/", "Everything a chat can do"), ("@", "Name someone"), ("Ctrl ,", "Settings"), ("Ctrl F or / in Settings", "Find a setting"), ("Ctrl Shift H", "Home"), ("Ctrl W", "Close the chat"), ("Ctrl Alt 1 … 9", "Another of your accounts"), ("Ctrl Shift .", "Stop everything on this PC"), ("Esc", "Close what is on top, and in the end the chat")];

    public static FrameworkElement Keys() => Card([.. All.Select(k => (UIElement)Row(12, Text(k.Item2, 14.5).Grow(), Badge(k.Item1)).Pad(14, 8))]);
    public static void ShowKeys() => Here.Shell.Sheet("Keyboard shortcuts", Keys(), 440);
}
