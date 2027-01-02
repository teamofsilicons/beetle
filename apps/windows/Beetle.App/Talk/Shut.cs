namespace Beetle.App.Talk;

/// <summary>A file that can't be opened says why where it would be, instead of a picture that never comes (Beetle.Core/GroupRules.cs FileShut).</summary>
public static class Shut
{
    /// <summary>In the place of a picture: a lock, its name and why.</summary>
    public static FrameworkElement Tile(FileRefusal why, string name) => Round(Col(7,
            Round(Icon(why.Over ? "file-x" : "lock-simple", 18, Skin.Second), Skin.White, 18).Wide(36).Tall(36).Middle(),
            name.IsBlank() ? null : Text(name, 14, null, FontWeights.Medium, false).Middle(),
            Small(why.Words, Skin.Second).With(t => t.TextAlignment = TextAlignment.Center)).At(HorizontalAlignment.Center, VerticalAlignment.Center), Skin.Muted, 14, new(12))
        .With(b => { b.MinWidth = 200; b.MinHeight = 130; b.MaxWidth = 340; }).Called(why.Words);

    /// <summary>Under a file, a voice note or a video: why it did not open, once it was tried. Opening it tries again.</summary>
    public static TextBlock Line(Attachment a, Brush? ink = null)
    {
        var at = ChatFiles.Address(a);
        var line = Text("", 11.5, ink ?? Skin.Soft).Show(false);
        void Show() { var why = FileShut.Why(at); line.Text = why?.Words ?? ""; line.Show(why is not null); }
        void Heard(string url) { if (url == at) line.Dispatcher.BeginInvoke(Show); }
        line.Loaded += (_, _) => { FileShut.Changed -= Heard; FileShut.Changed += Heard; Show(); };
        line.Unloaded += (_, _) => FileShut.Changed -= Heard;
        return line;
    }
}
