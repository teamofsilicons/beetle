namespace Beetle.Core.Tests;

public static class Make
{
    public static Hub Hub(Temp at, FakeBeetle beetle, bool signedIn = true)
    {
        var hub = new Hub(new Places(at["beetle"]), new PlainSeal(), "https://beetle.test", "test", beetle);
        if (signedIn) hub.Session.Save(new SignIn("https://beetle.test", "sid-1", "c:ana"));
        return hub;
    }

    /// <summary>All accounts of a PC, as the app has them: with the one signed in, or with none.</summary>
    public static Accounts Accounts(Temp at, FakeBeetle beetle, string? signedIn = "c:ana", Func<DateTimeOffset>? clock = null)
    {
        var places = new Places(at["beetle"]);
        if (signedIn is not null) new SignIns(places, new PlainSeal()).Put(new SignIn("https://beetle.test", "sid-1", signedIn), true);
        return new Accounts(places, new PlainSeal(), "https://beetle.test", "test", beetle, clock);
    }
}
