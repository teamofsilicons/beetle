using Beetle.Core;

namespace Beetle.Core.Tests;

/// <summary>The advanced level of a new silicon, and the Home's lists.</summary>
public class SetupTests
{
    private static readonly J Blueprint = J.Obj(
        ("minds", J.Arr(
            J.Obj(("name", "intuit"), ("model", "fast"), ("dna", J.Arr(File_("prompts/silicon.md"), File_("prompts/intuit.md")))),
            J.Obj(("name", "worker"), ("model", "code"), ("dna", J.Arr(File_("prompts/silicon.md")))))),
        ("files", J.Arr(J.Obj(("path", "prompts/silicon.md"), ("text", "You are a silicon.")), J.Obj(("path", "prompts/intuit.md"), ("text", "Talk.")))),
        ("genes", J.Arr(J.Obj(("id", "beetle:guide"), ("title", "Guide"), ("default", true)), J.Obj(("id", "beetle:careful"), ("title", "Careful hands"), ("default", false)))),
        ("apps", J.Obj(("core", J.Texts(["dm"])), ("default", J.Texts(["browser", "hook"])))));
    private static J File_(string path) => J.Obj(("entry", path), ("kind", "file"), ("path", path));

    [Fact]
    public void Nothing_changed_sends_nothing() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        b.On("GET", "/api/blueprint", _ => Blueprint);
        var s = new Setup(Make.Hub(t, b).Api);
        Assert.Null(s.Here);
        await s.Load();
        Assert.True(s.Here);
        Assert.Null(s.Sent);
        Assert.Null(await s.Check());
        Assert.Equal(["browser", "hook"], s.Apps);
        Assert.Equal(["beetle:guide"], s.View!["genes"].Items.Where(g => g.B("on")).Select(g => g.S("id")));
    });

    [Fact]
    public void Only_what_was_changed_is_sent() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        b.On("GET", "/api/blueprint", _ => Blueprint);
        var s = new Setup(Make.Hub(t, b).Api);
        await s.Load();
        s.SetModel("intuit", "claude/opus");
        s.SetOptions("worker", J.Obj(("effort", "high")));
        s.SetApp("hook", false);
        s.SetApp("calc", true);
        await s.SaveDna("intuit", s.View!["minds"][0]["dna"].Items.Append(J.Obj(("kind", "words"), ("text", "Be brief."))));
        await s.SavePrompt("prompts/silicon.md", "You are Scout.");
        await s.SaveGenes(["beetle:guide", "beetle:careful"]);
        Assert.Equal("{\"minds\":{\"intuit\":{\"model\":\"claude/opus\",\"dna\":[\"prompts/silicon.md\",\"prompts/intuit.md\",{\"words\":\"Be brief.\"}]},\"worker\":{\"modelOptions\":{\"effort\":\"high\"}}},\"files\":{\"prompts/silicon.md\":\"You are Scout.\"},\"genes\":[\"beetle:guide\",\"beetle:careful\"],\"apps\":[\"browser\",\"calc\"]}", s.Sent!.ToString());

        // One press takes back the last thing; the text as it was is no change.
        await s.Undo();
        Assert.True(s.Sent!["genes"].IsNull);
        await s.SavePrompt("prompts/silicon.md", "You are a silicon.");
        Assert.True(s.Sent["files"].IsNull);
        s.SetOptions("worker", J.Obj());
        s.SetModel("intuit", "");
        Assert.Equal(["intuit"], s.Sent["minds"].Fields.Keys);
    });

    [Fact]
    public void What_is_wrong_is_said_before_it_is_made() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        b.On("GET", "/api/blueprint", _ => Blueprint);
        b.On("POST", "/api/blueprint/check", _ => FakeBeetle.Wrong(400, "bad_request", "That model is not in your Home any more."));
        var s = new Setup(Make.Hub(t, b).Api);
        await s.Load();
        s.SetModel("intuit", "gone/model");
        Assert.Contains("not in your Home", await s.Check());
    });

    [Fact]
    public void An_older_Beetle_has_no_advanced_level() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        var s = new Setup(Make.Hub(t, b).Api);
        await s.Load();
        Assert.False(s.Here);
        Assert.Null(s.Sent);
        Assert.Null(s.View);
    });

    [Fact]
    public void A_new_silicon_is_made_with_what_was_chosen() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        b.On("GET", "/api/blueprint", Blueprint);
        b.On("GET", "/api/ids/available", J.Obj(("available", true)));
        b.On("POST", "/api/silicons", J.Obj(("handle", "scout"), ("displayName", "Scout")));
        b.On("POST", "/api/silicons/scout/deploy", J.Obj(("ok", true), ("silicon", J.Obj(("handle", "scout"), ("displayName", "Scout")))));
        var c = new Creating(Make.Hub(t, b));
        c.Named("Scout");
        await Until.True(() => c.Ready);
        await c.Setup.Load();
        c.Setup.SetModel("worker", "claude/opus");
        await c.Deploy();
        Assert.NotNull(c.Made);
        Assert.Equal("claude/opus", b.Heard.Single(h => h.Method == "POST" && h.Path == "/api/silicons").Body["advanced"]["minds"]["worker"].S("model"));
    });

    [Fact]
    public void A_change_for_every_silicon_can_be_put_back() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        J Who_(string h, bool follows) => J.Obj(("handle", h), ("id", "si:" + h), ("displayName", h.ToUpperInvariant()), ("minds", J.Arr(J.Obj(("name", "intuit"), ("kind", "fast"), ("follows", follows)))));
        b.On("GET", "/api/home/followers", J.Obj(("silicons", J.Arr(Who_("ana", true), Who_("ben", true), Who_("cy", false)))));
        b.On("GET", "/api/home/routing", J.Obj(("categories", J.Arr(J.Obj(("id", "fast"), ("revision", "r1"), ("models", J.Texts(["gpt/sol", "claude/haiku"])), ("options", J.Obj(("effort", "low"))))))));
        b.On("PUT", "/api/home/routing", J.Obj(("categories", J.Arr(J.Obj(("id", "fast"), ("revision", "r2"))))));
        var home = new HomeModel(Make.Hub(t, b));
        var reach = (await home.Reaches("fast", "ana"))!;
        Assert.Equal(["ANA", "BEN"], reach.Follow.Select(w => w.Name));
        Assert.Equal(["si:cy"], reach.Own.Select(w => w.Id));
        var undo = await home.ForAll(reach, "claude/haiku", J.Obj(("fastMode", true)));
        await undo();
        var sent = b.Heard.Where(h => h.Method == "PUT").Select(h => h.Body["lists"]["fast"].ToString()).ToList();
        Assert.Equal("{\"revision\":\"r1\",\"models\":[\"claude/haiku\",\"gpt/sol\"],\"options\":{\"effort\":\"low\",\"fastMode\":true}}", sent[0]);
        Assert.Equal("{\"revision\":\"r2\",\"models\":[\"gpt/sol\",\"claude/haiku\"],\"options\":{\"effort\":\"low\"}}", sent[1]);
    });

    [Fact]
    public void A_reset_does_what_its_preview_showed() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        b.On("POST", "/api/home/routing/reset/preview", J.Obj(("to", "latest"), ("stamp", "s1"), ("changes", J.Arr(J.Obj(("id", "fast")), J.Obj(("id", "code"))))));
        b.On("POST", "/api/home/routing/reset", J.Obj());
        var home = new HomeModel(Make.Hub(t, b));
        var seen = await home.PreviewReset("latest");
        await home.Reset(seen, ["code"]);
        Assert.Equal("{\"to\":\"latest\",\"only\":[\"code\"],\"stamp\":\"s1\"}", b.Heard.Single(h => h.Path == "/api/home/routing/reset").Body.ToString());
    });
}

public class SignInAgainTests
{
    [Fact]
    public void The_same_person_keeps_everything_and_the_old_sign_in_ends() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        b.On("POST", "/api/auth/app/redeem", J.Obj(("sid", "sid-2"), ("account", J.Obj(("id", "c:ana")))));
        b.On("POST", "/api/auth/logout", J.Obj(("ok", true)));
        var hub = Make.Hub(t, b);
        hub.Chats.Of("s:scout").Typed("Half a thou", 11);
        await hub.Repo.RedeemAgain("https://beetle.test", "code", "verifier");
        Assert.Equal("sid-2", hub.Session.Current!.Sid);
        Assert.Equal("Half a thou", hub.Chats.Of("s:scout").Input);
        Assert.Equal("beetle_sid=sid-1", b.Heard.Single(h => h.Path == "/api/auth/logout").Request.Headers.GetValues("Cookie").Single());
    });

    [Fact]
    public void Someone_else_is_turned_away() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        b.On("POST", "/api/auth/app/redeem", J.Obj(("sid", "sid-2"), ("account", J.Obj(("id", "c:ben")))));
        b.On("POST", "/api/auth/logout", J.Obj(("ok", true)));
        var hub = Make.Hub(t, b);
        var e = await Assert.ThrowsAsync<ApiError>(() => hub.Repo.RedeemAgain("https://beetle.test", "code", "verifier"));
        Assert.Contains("c:ben", e.Message);
        Assert.Equal("sid-1", hub.Session.Current!.Sid);
        Assert.Equal("beetle_sid=sid-2", b.Heard.Single(h => h.Path == "/api/auth/logout").Request.Headers.GetValues("Cookie").Single());
    });

    [Fact]
    public void An_answer_to_an_earlier_sign_in_ends_nothing() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        var hub = Make.Hub(t, b);
        var ended = 0;
        hub.Api.SignedOut += () => ended++;
        b.On("GET", "/api/old", _ => { hub.Session.Save(new SignIn("https://beetle.test", "sid-2", "c:ana")); return FakeBeetle.Wrong(401, "unauthenticated", "Sign in again."); });
        await Assert.ThrowsAsync<ApiError>(() => hub.Api.Get("/api/old"));
        Assert.Equal(0, ended);
        b.On("GET", "/api/now", _ => FakeBeetle.Wrong(401, "unauthenticated", "Sign in again."));
        await Assert.ThrowsAsync<ApiError>(() => hub.Api.Get("/api/now"));
        Assert.Equal(1, ended);
    });

    private static readonly J Pi = J.Parse("""
        {"id":"pi","plugin":"pi","name":"Pi","known":false,"ready":true,"accounts":[],"ways":[
         {"slot":"openai","method":"device_code","name":"OpenAI / Codex Device Code"},{"slot":"openai","method":"oauth","name":"OpenAI / Codex (OAuth)"},
         {"slot":"openrouter","method":"api_key","name":"OpenRouter API Key"},{"slot":"copilot","method":"oauth","name":"GitHub Copilot (OAuth)"},{"slot":"ollama","method":"local","name":"Local Ollama Server"}]}
        """u8.ToArray())!;

    [Fact]
    public void A_provider_with_several_ways_asks_which_in_plain_words()
    {
        Assert.Equal(["ChatGPT subscription", "OpenRouter key", "GitHub Copilot", "Your own Ollama server"], new Provider(Pi).Choices.Select(w => w.Words));
        // Those everyone knows go to their own sign-in, with a Beetle from before there were others too.
        Assert.Empty(new Provider(J.Obj(("id", "claude"), ("known", true), ("ways", Pi["ways"]))).Choices);
        Assert.Empty(new Provider(J.Obj(("id", "claude"), ("name", "Claude"))).Choices);
        Assert.Empty(new Provider(J.Obj(("id", "pi"), ("known", false), ("ways", J.Arr(Pi["ways"][2])))).Choices);
    }

    [Fact]
    public void The_way_that_was_chosen_is_said_and_its_key_goes_under_its_own_name() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        b.On("POST", "/api/home/connect", a => J.Obj(("step", J.Obj(("account", "a7"), ("kind", "form"), ("id", "st1"), ("fields", J.Arr(J.Obj(("name", "key"), ("label", "API key"), ("placeholder", "sk-…"), ("secret", true), ("required", true))))))));
        b.On("POST", "/api/home/auth", a => J.Obj(("kind", "done"), ("status", "authenticated"), ("account", "a7")));
        var pi = new Provider(Pi);
        var c = new Connecting(Make.Hub(t, b).Api, pi, null, pi.Choices[1]);
        await c.Start();
        var asked = b.Heard.Single(h => h.Path == "/api/home/connect").Body;
        Assert.Equal(("pi", "api_key", "openrouter"), (asked.S("plugin"), asked.S("method"), asked.S("slot")));
        Assert.Equal("OpenRouter key", c.LabelOf(c.Step!.Fields.Single()));
        await c.Submit(new Dictionary<string, string> { ["key"] = " made-up " });
        var sent = b.Heard.Single(h => h.Path == "/api/home/auth").Body;
        Assert.Equal(("submit", "a7", "st1", "made-up"), (sent.S("action"), sent.S("account"), sent.S("step"), sent["fields"].S("key")));
        Assert.Equal("a7", c.Connected);

        // One with a sign-in of its own is asked for as before: no way is named.
        var known = new Connecting(Make.Hub(t, b).Api, new Provider(J.Obj(("id", "claude"), ("plugin", "claude-code"), ("name", "Claude"))), "a1");
        await known.Start();
        var second = b.Heard.Last(h => h.Path == "/api/home/connect").Body;
        Assert.Equal(["account", "listens", "plugin"], second.Fields.Where(f => !f.Value.IsNull).Select(f => f.Key).Order());
        Assert.Equal("API key", known.LabelOf(known.Step!.Fields.Single()));
    });
}
