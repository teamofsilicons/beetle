namespace Beetle.App.Talk;

/// <summary>
/// A call between the messages, where it happened: a small card in the middle, as the day over a stretch of them is.
/// It opens the call. One nobody talked on offers to call, and one that goes on to come onto it.
/// </summary>
public static class CallRow
{
    public static FrameworkElement Make(Core.Chat chat, CallCard c)
    {
        var (ink, ground) = c.How == "missed" ? (Skin.Bad, Skin.BadSoft) : c.Going ? (Skin.Good, Skin.GoodSoft) : (Skin.Soft, Skin.Muted);
        var open = Tap(Row(10, Round(Icon(c.Icon, 16, ink, c.Going), ground, 15).Wide(30).Tall(30), Col(0, Text(c.Text, 13, null, FontWeights.Medium, false), c.Note.IsBlank() ? null : Tiny(c.Note)).Grow().At(v: VerticalAlignment.Center)),
            () => CallPage.Open(chat, c), 11, new(8, 7, 14, 7)).Called(c.Words).Id("call-card");
        var act = !Rings(chat) ? null
            : c.Going ? c.Join && Here.Repo.Features.JoinCall ? Act("Join", true, () => Ring(chat, false)).Tip("Join the call").Id("join-call-card") : null
            : c.Offers is { } words ? Act(words, false, () => Ring(chat, c.Video)).Id("call-back") : null;
        return Round(Row(0, open.Grow(), act), Skin.White, 12, null, Skin.Line).AtMost(420).Middle().Pad(0, 4);
    }

    private static Press Act(string words, bool join, Action go) => Btn(words, Kind.Second, null, go).With(b =>
    {
        b.MinHeight = 28;
        b.Padding = new(11, 0, 11, 0);
        b.Margin = new(0, 0, 8, 0);
        b.VerticalAlignment = VerticalAlignment.Center;
        if (!join) return;
        (b.Background, b.Hover, b.Down, b.BorderThickness) = (Skin.Good, Skin.Good, Skin.Good, new(0));
        ((TextBlock)((Flex)b.Content).Children[0]).Foreground = Skin.White;
    });

    /// <summary>The chat can be called from here at all.</summary>
    public static bool Rings(Core.Chat chat) => (chat.Cid is not null || chat.Silicon) && !chat.Interface.Now.Hides("call");

    /// <summary>Calls the chat, which is also how the call that goes on in it is joined.</summary>
    public static async void Ring(Core.Chat chat, bool video) => Here.Calls.Place(chat.Key, chat.Title, chat.Who, chat.Group, video && await Here.Calls.Films(chat.Key));
}
