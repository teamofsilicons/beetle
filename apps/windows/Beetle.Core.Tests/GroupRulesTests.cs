using Beetle.Core;

namespace Beetle.Core.Tests;

/// <summary>What a group says of itself: how many are in it, who may do what, its link, and why a file stays shut.</summary>
public class GroupRulesTests
{
    private static ChatInfo Info(string json) => new(J.Parse(json)!);

    [Fact]
    public void The_count_is_Beetles_own()
    {
        var g = Info("""{"id":"g","kind":"group","members":[{"id":"c:a"},{"id":"c:b","pending":true}],"count":{"all":3,"people":2,"silicons":1}}""");
        Assert.Equal("2 people, 1 silicon", g.Number().Words);
        Assert.Equal(3, g.Number().All);
    }

    [Fact]
    public void From_an_older_Beetle_the_invited_and_the_gone_are_not_counted()
    {
        var g = Info("""{"id":"g","kind":"group","canManage":true,"members":[{"id":"c:a","me":true},{"id":"si:s"},{"id":"c:b","pending":true},{"id":"c:d","deleted":true},{"id":"c:l","legacy":true}]}""");
        Assert.Equal("1 person, 1 silicon", g.Number().Words);
        Assert.Equal(["c:b"], g.Guests().Select(x => x.Who.Id));
        Assert.DoesNotContain("c:b", g.Inside().Select(x => x.Id));
        Assert.True(g.MayName() && g.MayPicture() && g.MayInvite() && g.MayTakeOut() && g.MayLeave());
        Assert.False(g.MayManage());
    }

    [Fact]
    public void Who_may_is_as_Beetle_says()
    {
        var g = Info("""{"id":"g","kind":"group","canManage":false,"members":[],"permissions":{"name":"owners","invite":"everyone"},"may":{"name":false,"invite":true,"leave":true}}""");
        Assert.True(g.MayInvite());
        Assert.False(g.MayName() || g.MayTakeOut() || g.MayManage());
        Assert.Equal("owners", g.More.Rules!["name"]);
    }

    [Fact]
    public void You_come_first_then_owners_then_who_is_there()
    {
        var g = Info("""{"id":"g","members":[{"id":"c:z","name":"Zoe"},{"id":"c:b","name":"Bo"},{"id":"c:o","name":"Ola","owner":true},{"id":"c:m","name":"Me","me":true}]}""");
        Assert.Equal(["c:m", "c:o", "c:z", "c:b"], g.Sorted(["c:z"]).Select(w => w.Id));
        Assert.Equal(["c:z", "c:b", "c:o"], g.Heirs().Select(w => w.Id));
    }

    [Fact]
    public void Only_this_Beetles_own_join_links_are_taken()
    {
        const string t = "0123456789abcdef0123456789abcdef01234567";
        Assert.Equal(t, GroupJoin.Token($"https://beetle.example/#/join/{t}", "https://beetle.example"));
        Assert.Null(GroupJoin.Token($"https://elsewhere.example/#/join/{t}", "https://beetle.example"));
        Assert.Null(GroupJoin.Token($"https://beetle.example.evil/#/join/{t}", "https://beetle.example"));
        Assert.Null(GroupJoin.Token($"https://beetle.example/#/join/{t}0", "https://beetle.example"));
        var j = new GroupJoin(J.Parse("""{"group":{"title":"Garden","seed":"g"},"by":{"name":"Ana"},"ask":true,"me":null}""")!);
        Assert.Equal(("out", "Garden", "Ana"), (j.State, j.Group.Name, j.By));
    }

    [Fact]
    public void Only_Beetles_own_refusals_are_a_reason()
    {
        const string at = "/api/media?u=group-rules-test";
        FileShut.Heard(at, new ApiError(503, "upstream", "x"));
        Assert.Null(FileShut.Why(at));
        FileShut.Heard(at, new ApiError(403, "sender_away", "Ana sent this before you joined.", "It opens when Ana is back."));
        Assert.Equal("Ana sent this before you joined. It opens when Ana is back.", FileShut.Why(at)?.Words);
        Assert.False(FileShut.Why(at)!.Over);
        FileShut.Heard(at, null);
        Assert.Null(FileShut.Why(at));
        Assert.True(FileRefusal.Of(new ApiError(404, "file_gone", "Gone."))!.Over);
    }
}
