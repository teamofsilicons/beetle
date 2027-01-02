using System.Globalization;

namespace Beetle.Core.Tests;

/// <summary>Settings without a window: where an address leads, finding a setting by its words, the quiet hours, a chat as a file, and what the panel at the foot of the list says.</summary>
public class SettingsTests
{
    [Theory]
    [InlineData("settings", "")]
    [InlineData("settings/storage", "storage")]
    [InlineData("settings/computer/terminals", "computer/terminals")]
    [InlineData("settings/a-section-of-tomorrow", "general")]
    [InlineData("home", "home")]
    [InlineData("pc", "computer")]
    [InlineData("pc/si:scout", "computer/si:scout")]
    [InlineData("silicon/scout/share", "silicons/scout/share")]
    [InlineData("silicon", null)]
    [InlineData("new/scout", null)]
    [InlineData("", null)]
    public void What_were_pages_of_the_window_lead_into_settings(string where, string? to) => Assert.Equal(to, SettingsAt.Of(where));

    [Fact]
    public void Every_section_has_an_address_and_stands_where_it_does_everywhere()
    {
        Assert.Equal(["general", "notifications", "calls", "storage", "home", "silicons", "widgets", "computer", "account", "privacy", "blocked", "your-data", "rules", "devices", "updates", "help"], SettingsAt.Sections.Select(s => s.Id));
        Assert.All(SettingsAt.Sections, s => Assert.Equal(s.Id, SettingsAt.Of("settings/" + s.Id)));
        Assert.Equal("Computer use", SettingsAt.Section("computer/activity").Label);
    }

    [Fact]
    public void A_setting_is_found_by_its_name_its_other_words_and_its_place()
    {
        SettingThing[] things = [new("Notifications", "notifications", "When someone writes", "alerts banners"), new("Quiet hours", "notifications", "Messages come without a sound", "night do not disturb", "still"),
            new("Sounds", "notifications", "When a message comes in", "noise mute", "sound"), new("Text size", "general", "Of the words in your chats", "font bigger", "text"), new("Zoë: General", "silicons/zoe", "", "zoe")];
        string[] Names(string q) => [.. SettingsFind.Find(q, things).Select(t => t.Title)];
        Assert.Equal(["Quiet hours"], Names("quiet"));
        Assert.Equal("Sounds", Names("sound")[0]);
        Assert.Equal(["Text size"], Names("font"));
        Assert.Equal(["Notifications", "Quiet hours", "Sounds"], Names("notif"));
        Assert.Equal(["Text size"], Names("  TEXT  siz "));
        Assert.Equal(["Zoë: General"], Names("zoe"));
        Assert.Empty(Names("quiet font"));
        Assert.Empty(Names("  "));
    }

    [Fact]
    public void Quiet_hours_go_over_midnight()
    {
        var night = new Stillness(true);
        Assert.Equal([false, true, true, true, false], new[] { 21 * 60 + 59, 22 * 60, 0, 7 * 60 - 1, 7 * 60 }.Select(night.Holds));
        Assert.Equal([false, true, true, false], new[] { 9 * 60 - 1, 9 * 60, 17 * 60 - 1, 17 * 60 }.Select(new Stillness(true, 9 * 60, 17 * 60).Holds));
        Assert.True(new Stillness(true, 60, 60).Holds(300));
        Assert.False(new Stillness(false).Holds(0));
        Assert.Equal(night, Stillness.Of(night.Json));
        Assert.Equal(new Stillness(false), Stillness.Of(J.Null));
    }

    private static List<Entry> Said() => [.. new[]
    {
        """{"id":"1","at":"2026-05-01T09:00:00Z","role":"silicon","from":{"id":"si:nova","name":"Nova"},"text":"Morning."}""",
        """{"id":"2","at":"2026-05-01T09:01:00Z","role":"user","text":"A photo","attachments":[{"kind":"image","name":"garden.png"}],"reply":{"id":"1","from":{"id":"si:nova","name":"Nova"},"text":"Morning."}}""",
        """{"id":"3","at":"2026-05-03T09:00:00Z","role":"silicon","from":{"id":"si:nova","name":"Nova"},"attachments":[{"kind":"audio","voice":true,"name":"","transcript":"Water it."}],"edited":true}""",
    }.Select(x => new Entry(J.Parse(x)!))];

    [Fact]
    public void A_chat_as_a_file_says_who_wrote_what_and_when()
    {
        var text = ChatSave.Text(Said(), "Nova", "Ana", new DateTime(2026, 5, 4), CultureInfo.InvariantCulture);
        Assert.StartsWith("Nova\nSaved from Beetle on Monday, 04 May 2026. 3 messages.\n", text);
        foreach (var part in new[] { "\nAna · ", "\n> Nova: Morning.\nA photo\n[Photo: garden.png]\n", "[Voice note] Water it." }) Assert.Contains(part, text);
        Assert.Equal(3, text.Split("\n--- ").Length);

        var j = J.Parse(ChatSave.Json(Said(), "Nova", "Ana"))!;
        Assert.Equal("Nova", j.S("chat"));
        Assert.Equal(["Morning.", "A photo", ""], j["messages"].Items.Select(m => m.S("text")));
        Assert.Equal("Ana", j["messages"].Items[1]["from"].S("name"));
        Assert.Equal("Nova", j["messages"].Items[1]["reply_to"].S("from"));
        Assert.True(j["messages"].Items[2].B("edited"));
        Assert.True(j["messages"].Items[0]["attachments"].IsNull);

        Assert.Equal("Trip coast 2026 2026-05-03", ChatSave.Name("Trip: coast/2026?", new DateTime(2026, 5, 3)));
        Assert.Equal("Chat 2026-05-03", ChatSave.Name("", new DateTime(2026, 5, 3)));
    }

    private static HomeView Home(bool ready, bool live, int accounts) => new(J.Parse($$"""{"ready":{{(ready ? "true" : "false")}},"live":{{(live ? "true" : "false")}},"providers":[{"id":"claude","name":"Claude","accounts":[{{string.Join(',', Enumerable.Range(0, accounts).Select(n => $$"""{"id":"{{n}}","name":"A"}"""))}}]}]}""")!);

    [Fact]
    public void The_panel_says_what_is_wrong_with_home()
    {
        Assert.Null(FootSay.Trouble(null, true));
        Assert.Null(FootSay.Trouble(Home(true, true, 1), true));
        Assert.Null(FootSay.Trouble(Home(false, true, 0), false));
        Assert.Equal("Home is offline", FootSay.Trouble(Home(true, false, 1), true));
        Assert.Equal("Set up your Home", FootSay.Trouble(Home(false, true, 0), true));
        Assert.Equal("Sign in to your AI account", FootSay.Trouble(Home(false, true, 1), true));
        // A Beetle from before this says nothing of it.
        Assert.Null(FootSay.Trouble(new HomeView(J.Parse("""{"ready":true,"providers":[]}""")!), true));
    }

    [Fact]
    public void Three_accounts_at_most_and_two_rings_each()
    {
        var left = new Dictionary<string, int?> { ["a"] = 90, ["b"] = 10, ["c"] = 50, ["d"] = 30, ["x"] = null };
        Assert.Equal(["b", "c", "d"], FootSay.Nearest(["a", "b", "c", "d"], k => left[k]));
        // One whose limits nobody knows comes last.
        Assert.Equal(["a", "b", "c"], FootSay.Nearest(["x", "a", "b", "c"], k => left[k]));
        Assert.Equal(["a", "b"], FootSay.Nearest(["a", "b"], k => left[k]));

        HomeAccount Of(params Meter[] m) => new("1", "A", true, null, [.. m], null);
        Assert.Equal([("5 hours", 80), ("Week", 20)], FootSay.Rings(Of(new("Week", 0.5, null, 604800), new("5 hours", 0.2, null, 18000), new("Opus, week", 0.8, null, 604800) { Label = "Week" }, new("Day", 0.9, null, 86400))));
        Assert.Equal([("Limit", 75)], FootSay.Rings(Of(new Meter(null, 0.25, null), new Meter("Nobody knows", null, null))));
        Assert.Empty(FootSay.Rings(Of()));
    }
}
