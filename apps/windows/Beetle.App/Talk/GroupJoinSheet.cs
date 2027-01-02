namespace Beetle.App.Talk;

/// <summary>What a group's link opens: the group, who gave the link, and joining it or asking to (web/group.js joinPage).</summary>
public static class GroupJoinSheet
{
    public static void Open(string token)
    {
        var at = $"/api/join/{token}";
        var box = new Border { Child = new Dots { HorizontalAlignment = HorizontalAlignment.Center, Height = 120 } };
        ISheet s = null!;
        static TextBlock Mid(string words) => Text(words, 14.5, Skin.Second).With(t => t.TextAlignment = TextAlignment.Center);
        static Press Wide(Press b) { b.HorizontalAlignment = HorizontalAlignment.Stretch; b.MinHeight = 38; return b; }
        void Chat(string cid) { s.Close(); Here.Shell.OpenChat("c:" + cid); }
        async Task Read() => Show(new GroupJoin(await Here.Api.Get(at)));
        void Show(GroupJoin j)
        {
            var words = j.State switch { "in" => "You are in this group.", "asked" => "You asked to join. It shows up in your chats when someone there lets you in.", _ => j.Ask ? "Someone there lets you in." : $"{j.By} invited you." };
            UIElement?[] acts = j.State switch
            {
                "in" => [Wide(Btn("Open", Kind.Accent, null, () => { if (j.Chat is { } c) Chat(c); }))],
                "asked" => [Wide(Btn("Done", Kind.Accent, null, () => s.Close())), Wide(Btn("Take it back", Kind.Quiet).Does(async () => { await Here.Api.Delete(at); await Read(); }))],
                _ => [Wide(Btn(j.Ask ? "Ask to join" : "Join", Kind.Accent).Does(async () =>
                {
                    var r = await Here.Api.Post(at);
                    if (r["chat"].So("id") is not { } c) { await Read(); return; }
                    await Here.Repo.LoadRail();
                    Chat(c);
                })), Wide(Btn("Not now", Kind.Quiet, null, () => s.Close()))],
            };
            box.Child = Col(8, new Avatar(j.Group, 96).Middle(), Heading(j.Group.Name).With(t => t.TextAlignment = TextAlignment.Center), j.Count is { } n ? Small(n.Words).Middle() : null,
                j.About.IsBlank() ? null : Mid(j.About).With(t => t.MaxHeight = 120), Mid(words), Col(6, acts).Pad(0, 10, 0, 0), j.State == "in" || ReportSheet.Quiet(About.Invite($"{Here.Api.Base}/#/join/{token}")) is not { } report ? null : report.Middle());
        }
        s = Here.Shell.Sheet("Group", box, 380);
        Here.Do(async () => { try { await Read(); } catch (ApiError e) { box.Child = Col(8, Round(Icon("link-simple", 26, Skin.Soft), Skin.Muted, 16).Wide(58).Tall(58).Middle(), Title("This link doesn’t work").Middle(), Mid(e.Saying), Wide(Btn("Close", Kind.Second, null, () => s.Close())).Pad(0, 10, 0, 0)); } });
    }
}
