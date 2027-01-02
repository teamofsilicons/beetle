using System.Security.Cryptography;
using System.Text;
using Beetle.Core.Org;

namespace Beetle.Core.Tests;

/// <summary>The sums behind the pages about organizations.</summary>
public class OrgPartsTests
{
    [Fact]
    public void The_square_of_a_picture_stays_in_it()
    {
        Assert.False(SquareCut.Needed(400, 404));
        Assert.True(SquareCut.Needed(400, 300));
        var c = new SquareCut(400, 300);
        Assert.Equal((50, 0, 300), (c.X, c.Y, c.Side));
        c.Move(500, 20);
        Assert.Equal((100, 0), (c.X, c.Y));
        // Smaller around its own middle, and then there is room to move the other way too.
        c.To(2);
        Assert.Equal((175, 75, 150), (c.X, c.Y, c.Side));
        c.Step(0, 1);
        Assert.Equal(84, c.Y);
        c.To(9);
        Assert.Equal(SquareCut.Most, c.Zoom);
        // Larger again: what would lie outside is pushed back in.
        c.Move(900, 900);
        c.To(0.2);
        Assert.Equal((1, 100, 0), (c.Zoom, c.X, c.Y));
    }

    // (As web/qr.js draws the same words, which was read with a phone.)
    [Theory]
    [InlineData("Hi", 21, "da359caea8895b42")]
    [InlineData("https://beetle.example/#/org/join/abcdefghijklmnop", 33, "f00ce795fedc9730")]
    [InlineData("https://beetle.example/#/org/join/k7Gq2-k7Gq2-k7Gq2-k7Gq2-k7Gq2-k7Gq2-k7Gq2-k7Gq2-k7Gq2-k7Gq2-k7Gq2-k7Gq2-", 41, "e445fe1470120c66")]
    [InlineData(null, 61, "c731814ccd946c75")]
    public void A_code_has_the_same_squares_as_on_the_web(string? words, int size, string sum)
    {
        var on = QrCode.Of(words ?? new string('x', 250))!;
        Assert.Equal(size, on.GetLength(0));
        var rows = string.Join('\n', Enumerable.Range(0, size).Select(y => string.Concat(Enumerable.Range(0, size).Select(x => on[y, x] ? '1' : '0'))));
        Assert.Equal(sum, Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(rows)))[..16].ToLowerInvariant());
    }
    [Fact]
    public void Too_much_for_a_code_is_none() => Assert.Null(QrCode.Of(new string('x', 400)));

    [Fact]
    public void The_first_silicon_begins_with_a_Home_only_while_there_is_none() => Town.With(async t =>
    {
        t.Lists["c:ana"] = [Town.Chat("c:bo", "Bo")];
        t.More = _ => J.Obj(("home_made", false));
        t.B.On("GET", "/api/home", J.Obj(("ready", true)));
        var a = t.Open();
        var repo = (await Town.In(a, "c:ana")).Hub.Repo;
        Assert.True(repo.HomeFirst);
        repo.HomeIsMade();
        Assert.False(repo.HomeFirst);
        // There is one, and nothing in it that could think.
        t.More = null;
        t.B.On("GET", "/api/home", J.Obj(("ready", false)));
        await repo.Load();
        Assert.True(repo.HomeFirst);
        t.B.On("GET", "/api/home", J.Obj(("ready", true)));
        await repo.Load();
        Assert.False(repo.HomeFirst);
        // Somebody who has a silicon is never asked.
        t.B.On("GET", "/api/home", J.Obj(("ready", false)));
        t.Lists["c:ana"] = [Town.Chat("s:scout", "Scout").With("role", "custodian")];
        await repo.Load();
        Assert.False(repo.HomeFirst);
    });

    [Fact]
    public void An_organization_that_is_open_is_not_gone_on_with() => Town.With(async t =>
    {
        t.B.On("GET", "/api/orgs/available", J.Obj(("available", true))).On("POST", "/api/orgs", J.Obj(("org", J.Obj(("org_id", "acme"), ("name", "Acme"))), ("work_account", J.Obj(("id", "c:ana.acme")))));
        var a = t.Open();
        await Town.In(a, "c:ana");
        var m = new MakeOrg(a, TimeSpan.Zero);
        m.Start();
        m.Called("Acme");
        for (var i = 0; i < 100 && !m.Ok; i++) await Task.Delay(10);
        m.Next();
        await m.Make();
        Assert.Equal(MakeOrg.At.Ready, m.Now);
        // Closed in between: it goes on there.
        var again = new MakeOrg(a, TimeSpan.Zero);
        again.Start();
        Assert.Equal((MakeOrg.At.Ready, "c:ana.acme"), (again.Now, again.Account));
        MakeOrg.Opened(a, "c:ana.globex");
        again.Start();
        Assert.Equal(MakeOrg.At.Ready, again.Now);
        MakeOrg.Opened(a, "c:ana.acme");
        var next = new MakeOrg(a, TimeSpan.Zero);
        next.Start();
        Assert.Equal((MakeOrg.At.Details, ""), (next.Now, next.Name));
    });
}
