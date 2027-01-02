namespace Beetle.Core;

/// <summary>How the column a silicon keeps beside a chat's messages was left on this PC: there or put away, and how wide.</summary>
public sealed class ChatSide
{
    public const double Least = 220, Widest = 640;
    public const string Kept = "chat_sides";
    private readonly Prefs _prefs;
    private readonly string _chat;
    private double? _before;

    public ChatSide(Prefs prefs, string chat)
    {
        (_prefs, _chat) = (prefs, chat);
        var was = prefs[Kept][chat];
        Open = was["open"].Flag ?? true;
        Width = was.D("width");
    }

    public bool Open { get; private set; }
    /// <summary>As wide as it was made by hand; null is as wide as it comes.</summary>
    public double? Width { get; private set; }

    public void Toggle() { Open = !Open; Keep(); }

    /// <summary>How wide it is shown, when the messages leave it <paramref name="most"/>.</summary>
    public double Wide(double comes, double most) => Fit(Width ?? comes, most);
    public static double Fit(double asked, double most) => Math.Max(Least, Math.Min(Math.Round(asked), Math.Min(Widest, most)));

    /// <summary>Its edge was taken hold of.</summary>
    public void Take() => _before = Width;

    /// <summary>Dragged to be this wide; as good as shut it is put away, and comes back as wide as it was before. Says whether it is still there.</summary>
    public bool Drag(double asked, double most, bool closes)
    {
        if (closes && asked < Least / 2) { (Width, Open) = (_before, false); Keep(); return false; }
        Width = Fit(asked, most);
        return true;
    }

    public void Set(double? width) { Width = width; Keep(); }

    public void Keep() => _prefs[Kept] = (_prefs[Kept] is { IsObject: true } all ? all : J.Obj()).With(_chat, Open && Width is null ? null : J.Obj(("open", Open), ("width", Width)));
}
