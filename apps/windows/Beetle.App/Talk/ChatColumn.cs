using System.Windows.Controls.Primitives;

namespace Beetle.App.Talk;

// The column a silicon keeps beside the messages: made wider or narrower by its edge, put away, and brought back by the
// button at the top. It is kept for this chat on this PC (ChatSide).
public sealed partial class ChatView
{
    private const double Comes = 300, Messages = 460;        // as wide as it is made; the room the messages keep
    private readonly ChatSide _sideIs;
    private readonly Thumb _sideEdge = new() { Width = 8, Opacity = 0, Cursor = Cursors.SizeWE, HorizontalAlignment = HorizontalAlignment.Left, Visibility = Visibility.Collapsed };
    private Press? _sideTurn;

    private double Most => ActualWidth > 0 ? ActualWidth - Messages : Comes;
    private double ColumnWide => Chat.Interface.Now.SideResizes ? _sideIs.Wide(Comes, Most) : Comes;

    private static Press Mirrored(Press b) => b.With(x => { x.RenderTransformOrigin = new(0.5, 0.5); x.RenderTransform = new ScaleTransform(-1, 1); });

    private Thumb Edge()
    {
        _sideEdge.Called("Resize side panel").Id("side-edge");
        _sideEdge.ToolTip = "Drag to resize · Double-click to reset";
        _sideEdge.DragStarted += (_, _) => _sideIs.Take();
        _sideEdge.DragDelta += (_, e) => { if (!_sideIs.Drag(_custom.ActualWidth - e.HorizontalChange, Most, Chat.Interface.Now.SideCloses)) _sideEdge.CancelDrag(); Sides(); };
        _sideEdge.DragCompleted += (_, _) => _sideIs.Keep();
        _sideEdge.MouseDoubleClick += (_, _) => { _sideIs.Set(null); Sides(); };
        _sideEdge.KeyDown += (_, e) =>
        {
            double? to = e.Key switch { Key.Left => ColumnWide + 16, Key.Right => ColumnWide - 16, Key.Home => ChatSide.Least, Key.End => ChatSide.Widest, _ => null };
            if (to is not { } w) return;
            e.Handled = true;
            _sideIs.Set(ChatSide.Fit(w, Most));
            Sides();
        };
        return _sideEdge;
    }

    /// <summary>The column, its edge and its button are as they were left.</summary>
    private void Sides()
    {
        var now = Chat.Interface.Now;
        var there = _custom.Child is not null;
        var on = there && (_sideIs.Open || !now.SideCloses);
        _custom.Show(on);
        _custom.Width = there ? ColumnWide : double.NaN;
        _sideEdge.Show(on && now.SideResizes);
        if (_sideTurn is null) return;
        _sideTurn.Show(there && now.SideCloses);
        _sideTurn.Tip(_sideIs.Open ? "Hide side panel" : "Show side panel");
    }

    private void TurnSide() { _sideIs.Toggle(); Sides(); }
}
