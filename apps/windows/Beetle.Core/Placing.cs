namespace Beetle.Core;

/// <summary>A box on the screen, by its sides.</summary>
public readonly record struct Box4(double Left, double Top, double Right, double Bottom)
{
    public double Wide => Math.Max(0, Right - Left);
    public double Tall => Math.Max(0, Bottom - Top);
    public Box4 Less(double all) => new(Left + all, Top + all, Right - all, Bottom - all);
    /// <summary>All of <paramref name="o"/> is in it.</summary>
    public bool Holds(Box4 o, double give = 0.01) => o.Left >= Left - give && o.Top >= Top - give && o.Right <= Right + give && o.Bottom <= Bottom + give;
    public bool Meets(Box4 o, double give = 0.01) => o.Left < Right - give && o.Right > Left + give && o.Top < Bottom - give && o.Bottom > Top + give;
}

/// <summary>
/// Where something that floats goes, so that none of it is ever cut off: on the side it is asked for, on the other one
/// when there is more room, moved until it fits, and no larger than the room there is. The same rules as the web's
/// (web/tab/float.js). It counts only; <c>Beetle.App/Ui/Float.cs</c> asks it for every menu, picker and tip.
/// </summary>
public static class Placing
{
    public enum Side { Below, Above, Right, Left }
    public enum Line { Start, Middle, End }

    /// <summary>How something stands to what it belongs to.</summary>
    /// <param name="Line">Which edges are in one line: their first ones, their middles or their last ones.</param>
    /// <param name="Gap">What is left free between the two.</param>
    /// <param name="Clear">It never lies over what it belongs to, and is rather less tall, as far as <see cref="Least"/> goes.</param>
    /// <param name="Shift">Moved along that edge: a submenu's first line is level with the line that opened it.</param>
    public sealed record How(Side Side = Side.Below, Line Line = Line.Start, double Gap = 6, bool Clear = false, double Shift = 0);

    /// <summary>Less tall than this, something is of no use: it then lies over what it belongs to.</summary>
    public const double Least = 96;

    private static bool Upright(Side s) => s is Side.Below or Side.Above;
    private static Side Turned(Side s) => s switch { Side.Below => Side.Above, Side.Above => Side.Below, Side.Right => Side.Left, _ => Side.Right };
    private static double Between(double x, double low, double high) => Math.Max(low, Math.Min(x, high));
    private static double Free(Side s, Box4 at, Box4 room, double gap) => s switch { Side.Below => room.Bottom - at.Bottom, Side.Above => at.Top - room.Top, Side.Right => room.Right - at.Right, _ => at.Left - room.Left } - gap;

    /// <summary>How large it may be at most. What it holds scrolls when that is more.</summary>
    public static (double W, double H) Most(Box4 at, Box4 room, How how)
    {
        var tall = room.Tall;
        if (how.Clear && Upright(how.Side) && Math.Max(Free(Side.Below, at, room, how.Gap), Free(Side.Above, at, room, how.Gap)) is var free and >= Least) tall = Math.Min(tall, free);
        return (room.Wide, tall);
    }

    /// <summary>The box it takes, and the side it is on.</summary>
    /// <param name="beyond">For one that stands beside something: what it goes below or above when neither side has room. A submenu then lies under its whole menu, not over its lines.</param>
    public static (Box4 Box, Side Side) Spot(double wide, double tall, Box4 at, Box4 room, How how, Box4? beyond = null)
    {
        var (w, h) = (Math.Min(wide, room.Wide), Math.Min(tall, room.Tall));
        var (by, gap) = (at, how.Gap);
        bool Fits(Side s) => Free(s, by, room, gap) >= (Upright(s) ? h : w);
        Side? First(Side s) => Fits(s) ? s : Fits(Turned(s)) ? Turned(s) : null;
        var to = First(how.Side);
        if (to is null && !Upright(how.Side)) { by = beyond ?? at; to = First(Side.Below); if (to is null) by = at; }
        var side = to ?? (Free(Turned(how.Side), by, room, gap) > Free(how.Side, by, room, gap) ? Turned(how.Side) : how.Side);
        if (to is null && how.Clear && Upright(side) && Free(side, by, room, gap) is var free and >= Least) h = Math.Min(h, free);
        double Along(double first, double last, double size) => how.Shift + how.Line switch { Line.Start => first, Line.End => last - size, _ => (first + last - size) / 2 };
        var (left, top) = side switch
        {
            Side.Below => (Along(by.Left, by.Right, w), by.Bottom + gap),
            Side.Above => (Along(by.Left, by.Right, w), by.Top - gap - h),
            Side.Right => (by.Right + gap, Along(by.Top, by.Bottom, h)),
            _ => (by.Left - gap - w, Along(by.Top, by.Bottom, h)),
        };
        (left, top) = (Between(left, room.Left, room.Right - w), Between(top, room.Top, room.Bottom - h));
        return (new(left, top, left + w, top + h), side);
    }
}
