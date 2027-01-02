namespace Beetle.Core.Org;

/// <summary>The square that is used of a picture: it is moved about in it, and made smaller to show less. All in the picture's own pixels.</summary>
public sealed class SquareCut(double width, double height)
{
    public const double Most = 4;
    private readonly double _short = Math.Min(width, height);

    /// <summary>1 is as large as fits, 4 a quarter of that.</summary>
    public double Zoom { get; private set; } = 1;
    public double X { get; private set; } = (width - Math.Min(width, height)) / 2;
    public double Y { get; private set; } = (height - Math.Min(width, height)) / 2;
    public double Side => _short / Zoom;

    /// <summary>One that is square already isn't asked about.</summary>
    public static bool Needed(double width, double height) => Math.Min(width, height) > 0 && Math.Abs(width - height) / Math.Min(width, height) >= 0.02;

    public void Move(double dx, double dy) => (X, Y) = (Math.Clamp(X + dx, 0, width - Side), Math.Clamp(Y + dy, 0, height - Side));
    /// <summary>A step with the keyboard.</summary>
    public void Step(int x, int y) => Move(x * _short * 0.03, y * _short * 0.03);
    /// <summary>Around its own middle.</summary>
    public void To(double zoom)
    {
        var was = Side;
        Zoom = Math.Clamp(zoom, 1, Most);
        Move((was - Side) / 2, (was - Side) / 2);
    }
}
