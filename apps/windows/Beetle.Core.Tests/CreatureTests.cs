using Beetle.Core;

namespace Beetle.Core.Tests;

public class CreatureTests
{
    // fixtures/creatures.json is what web/avatar.js draws for the same seeds.
    [Fact]
    public void Every_silicon_looks_as_it_does_on_the_web()
    {
        var all = J.Parse(File.ReadAllBytes("fixtures/creatures.json"))!.Items;
        Assert.True(all.Count > 10);
        foreach (var x in all)
        {
            var look = Creature.For(x.S("seed"));
            var cells = look.Cells.Select(c => $"{c.Col},{c.Row},#{c.Color.R:x2}{c.Color.G:x2}{c.Color.B:x2}").Order(StringComparer.Ordinal).ToList();
            Assert.Equal(x.Strings("cells").Order(StringComparer.Ordinal).ToList(), cells);
        }
    }

    [Fact]
    public void A_new_one_is_never_grey() { for (var i = 0; i < 60; i++) Assert.NotEqual("mono", Creature.For(Creature.NewSeed()).Palette); }
}
