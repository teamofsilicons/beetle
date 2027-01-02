using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using static Beetle.Core.Placing;

namespace Beetle.Core.Tests;

/// <summary>Where a menu, a picker or a tip goes: all of it is on the screen, whatever the screen and wherever it was opened.</summary>
public class PlacingTests
{
    private static readonly Box4 Room = new(0, 0, 1000, 700);
    private static Box4 At(double x, double y, double w = 40, double h = 30) => new(x, y, x + w, y + h);

    [Fact]
    public void It_is_on_the_side_it_is_asked_for_and_on_the_other_one_when_there_is_no_room()
    {
        Assert.Equal((new Box4(100, 136, 300, 336), Side.Below), Spot(200, 200, At(100, 100), Room, new()));
        Assert.Equal((new Box4(100, 394, 300, 594), Side.Above), Spot(200, 200, At(100, 600), Room, new()));
        Assert.Equal((new Box4(100, 394, 300, 594), Side.Above), Spot(200, 200, At(100, 600), Room, new(Side.Above)));
        Assert.Equal((new Box4(100, 46, 300, 246), Side.Below), Spot(200, 200, At(100, 10), Room, new(Side.Above)));
        Assert.Equal((new Box4(146, 88, 346, 288), Side.Right), Spot(200, 200, At(100, 100), Room, new(Side.Right, Shift: -12)));
        Assert.Equal((new Box4(694, 100, 894, 300), Side.Left), Spot(200, 200, At(900, 100), Room, new(Side.Right)));
    }

    [Fact]
    public void Its_edges_are_in_line_and_it_moves_when_it_would_be_cut_off()
    {
        Assert.Equal(440, Spot(200, 50, At(600, 100), Room, new(Line: Line.End)).Box.Left);
        Assert.Equal(520, Spot(200, 50, At(600, 100), Room, new(Line: Line.Middle)).Box.Left);
        Assert.Equal(800, Spot(200, 50, At(950, 100), Room, new()).Box.Left);
        Assert.Equal(0, Spot(200, 50, At(20, 100), Room, new(Line: Line.End)).Box.Left);
        Assert.Equal(500, Spot(200, 200, At(100, 650), Room, new(Side.Right)).Box.Top);
    }

    [Fact]
    public void One_that_is_larger_than_the_screen_is_made_smaller()
    {
        Assert.Equal((1000, 700), Most(At(100, 100), Room, new()));
        Assert.Equal(new Box4(0, 0, 1000, 700), Spot(4000, 4000, At(100, 100), Room, new()).Box);
    }

    [Fact]
    public void A_picker_leaves_free_what_it_belongs_to_as_long_as_that_is_of_any_use()
    {
        var how = new How(Side.Above, Gap: 8, Clear: true);
        // 292 above, 362 below: less tall, and under it.
        Assert.Equal((1000, 362), Most(At(100, 300), Room, how));
        Assert.Equal((new Box4(100, 338, 300, 700), Side.Below), Spot(200, 420, At(100, 300), Room, how));
        // A window of a hundred and fifty: over it, rather than a strip of a list.
        var low = new Box4(0, 0, 1000, 150);
        Assert.Equal((1000, 150), Most(At(100, 60), low, how));
        Assert.Equal(new Box4(100, 0, 300, 150), Spot(200, 420, At(100, 60), low, how).Box);
    }

    [Fact]
    public void A_submenu_without_room_beside_its_menu_lies_under_the_whole_menu()
    {
        var narrow = new Box4(0, 0, 320, 700);
        var menu = new Box4(20, 50, 300, 250);
        Assert.Equal((new Box4(26, 254, 226, 404), Side.Below), Spot(200, 150, new(26, 100, 294, 130), narrow, new(Side.Right, Gap: 4), menu with { Left = 26 }));
    }

    /// <summary>What opens a menu or a popup by itself, or says where a tip goes, would be cut off one day: Ui/Float.cs does that for all of them.</summary>
    [Fact]
    public void Nothing_in_the_app_floats_without_it()
    {
        static string Here([CallerFilePath] string at = "") => at;
        var app = new DirectoryInfo(Path.Combine(Path.GetDirectoryName(Here())!, "..", "Beetle.App"));
        Assert.True(app.Exists, "The app's own files are not where they were when this was built.");
        var files = app.EnumerateFiles("*", SearchOption.AllDirectories).Where(f => f.Extension is ".cs" or ".xaml" && f.Name != "Float.cs" && !Regex.IsMatch(Path.GetRelativePath(app.FullName, f.FullName), @"^(obj|bin)[\\/]")).ToList();
        Assert.True(files.Count > 50);
        var alone = new Regex(@"IsOpen = true|PlacementMode|Placement(Target)? ?=(?!""\{Binding RelativeSource)|ToolTipService\.SetPlacement|IsDropDownOpen|<Popup (?![^>]*ui:Float\.Submenu)|ComboBox|DatePicker");
        Assert.Empty(files.SelectMany(f => File.ReadLines(f.FullName).Where(l => alone.IsMatch(l)).Select(l => $"{f.Name}: {l.Trim()}")));
    }

    /// <summary>A few thousand of them: sizes, sides, screens as small as a phone, and things that are themselves half off the screen.</summary>
    [Fact]
    public void None_of_it_is_ever_cut_off()
    {
        var dice = new Random(21);
        double D(double low, double high) => low + dice.NextDouble() * (high - low);
        for (var n = 0; n < 20_000; n++)
        {
            var (x, y) = (D(-2000, 2000), D(-1000, 1000));
            var room = new Box4(x, y, x + D(120, 2000), y + D(80, 1400));
            var (ax, ay) = (D(room.Left - 300, room.Right + 300), D(room.Top - 300, room.Bottom + 300));
            var at = At(ax, ay, D(0, 400), D(0, 200));
            var how = new How((Side)dice.Next(4), (Line)dice.Next(3), D(0, 12), dice.Next(2) == 0, dice.Next(3) == 0 ? D(-20, 20) : 0);
            var most = Most(at, room, how);
            var (wide, tall) = (Math.Min(D(10, 2500), most.W), Math.Min(D(10, 2000), most.H));
            var (box, side) = Spot(wide, tall, at, room, how, dice.Next(2) == 0 ? new(at.Left - 20, at.Top - 60, at.Right + 20, at.Bottom + 60) : null);
            var told = $"{wide:0}x{tall:0} {how} at {at} in {room}: {side} {box}";
            Assert.True(room.Holds(box), told);
            // What was limited beforehand needs no more taken off it.
            Assert.True(Math.Abs(box.Wide - wide) < 0.01 && Math.Abs(box.Tall - tall) < 0.01, told);
            // Where there is room on a side, it doesn't lie over what it belongs to.
            var fits = at.Top - room.Top - how.Gap >= tall || room.Bottom - at.Bottom - how.Gap >= tall;
            if (how.Side is Side.Below or Side.Above && fits && room.Holds(at)) Assert.False(box.Meets(at), told);
        }
    }
}
