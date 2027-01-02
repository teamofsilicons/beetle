namespace Beetle.Core;

/// <summary>
/// The names this app counts by: for each place and each control of it, its name in server/measure-names.json (a test holds
/// them together). A control is known by its automation id, up to the colon; one without an id has its name on it in the
/// code (<c>.Counts("message.reply")</c>). What has no name here isn't counted. Birthdays and festivals have none, on purpose.
/// </summary>
public static class Counted
{
    private static readonly Dictionary<string, string> Places = new()
    {
        ["start"] = "start", ["org/new"] = "org_new", ["org/welcome"] = "org_invites", ["org/join"] = "join", ["org/invite"] = "invite", ["invite"] = "invite",
        ["new"] = "new_silicon", ["welcome"] = "welcome", ["chats"] = "chats", ["sign-in"] = "sign_in", ["call"] = "call", ["ringing"] = "call_ringing", ["age"] = "age",
        ["settings/general"] = "settings_general", ["settings/notifications"] = "settings_notifications", ["settings/calls"] = "settings_calls", ["settings/storage"] = "settings_storage", ["settings/home"] = "home", ["settings/silicons"] = "settings_silicons",
        ["settings/widgets"] = "settings_widgets", ["settings/computer"] = "settings_device", ["settings/account"] = "settings_account", ["settings/privacy"] = "settings_privacy", ["settings/devices"] = "settings_devices", ["settings/updates"] = "settings_updates", ["settings/help"] = "settings_help",
        ["settings/org"] = "organization", ["settings/org-profile"] = "org_settings", ["settings/org-members"] = "org_people", ["settings/org-teams"] = "org_teams", ["settings/org-invites"] = "org_invites", ["settings/org-silicons"] = "org_silicons", ["settings/org-home"] = "org_home", ["settings/org-activity"] = "org_activity", ["settings/org-security"] = "org_settings", ["settings/org-owners"] = "org_settings", ["settings/org-leave"] = "org_settings",
    };
    /// <summary>A part that has one thing open inside of it: a person, a team, a device.</summary>
    private static readonly Dictionary<string, string> Inside = new() { ["settings/org-members"] = "org_person", ["settings/org-teams"] = "org_team", ["settings/devices"] = "device" };
    private static readonly Dictionary<string, string> OfSilicon = new() { ["general"] = "silicon_general", ["apps"] = "silicon_apps", ["who"] = "silicon_people", ["share"] = "silicon_people", ["info"] = "silicon_info", ["models"] = "silicon_models", ["prompts"] = "silicon_dna", ["logs"] = "silicon_logs" };

    /// <summary>The screen a place is: "org/new", "settings/org-members/u-1", "settings/silicons/pebble/logs". Null when it has no name.</summary>
    public static string? Screen(string place)
    {
        var p = place.Split('/');
        var two = string.Join('/', p.Take(2));
        if (two == "settings/silicons" && p.Length > 2) return OfSilicon.GetValueOrDefault(p.ElementAtOrDefault(3).OrNull() ?? "general");
        if (p.Length > 2 && p[2].Length > 0 && Inside.TryGetValue(two, out var one)) return one;
        return Places.GetValueOrDefault(two) ?? Places.GetValueOrDefault(p[0]);
    }
    public static string Chat(bool silicon, bool group) => group ? "chat_group" : silicon ? "chat" : "chat_person";

    private static readonly Dictionary<string, string> ById = new()
    {
        ["new"] = "list.new", ["accept"] = "list.accept", ["accept-chat"] = "list.accept", ["settings"] = "settings.open",
        ["send"] = "composer.send", ["add"] = "composer.attach", ["voice"] = "composer.voice", ["voice-send"] = "composer.voice_send", ["pick"] = "composer.emoji", ["model"] = "composer.model", ["message-again"] = "message.again",
        ["call"] = "chat.call", ["video-call"] = "chat.video", ["join-call"] = "chat.join_call", ["join-call-card"] = "chat.join_call", ["chat-title"] = "chat.info", ["chat-more"] = "chat.more", ["side-panel"] = "chat.side", ["save-chat"] = "chat.save",
        ["call-end"] = "call.hang_up", ["call-mute"] = "call.mute", ["call-video"] = "call.camera", ["share-screen"] = "call.screen", ["call-agree"] = "call.screen_agree", ["call-add"] = "call.add", ["call-remove"] = "call.remove", ["call-small"] = "call.minimise", ["call-send"] = "call.move", ["offer-take"] = "call.move", ["move-call-here"] = "call.move",
        ["open-edit"] = "viewer.edit", ["open-download"] = "viewer.download", ["open-send"] = "viewer.forward",
        ["create"] = "create.make", ["silicon-remove"] = "silicon.remove", ["ask-create"] = "silicon.yes", ["ask-decline"] = "silicon.no", ["ask-send"] = "org.request", ["let-use"] = "silicon.who", ["let-member"] = "silicon.who", ["share-send"] = "silicon.share",
        ["connect-open"] = "home.open_link", ["connect"] = "home.connect", ["sign-out"] = "settings.sign_out", ["sign-out-one"] = "settings.sign_out", ["sign-out-all"] = "settings.sign_out", ["update-here"] = "settings.update", ["hotkey"] = "settings.key",
        ["account"] = "account.switch", ["add-account"] = "account.add", ["add-other"] = "account.add", ["use-photo"] = "account.photo",
        ["deny"] = "device.deny", ["dont-allow"] = "device.deny", ["each"] = "device.allow", ["allow"] = "device.allow", ["always"] = "device.always", ["stop-everything"] = "device.stop",
        ["org-make"] = "org.make", ["invite-send"] = "org.invite", ["link-make"] = "org.link", ["yes"] = "org.accept", ["out-of-team"] = "org.team_remove", ["new-team"] = "org.team_make", ["leave"] = "org.leave", ["join-go"] = "invite.accept", ["guest-go"] = "invite.accept", ["join-decline"] = "invite.refuse",
        ["update"] = "app.refresh", ["settings-back"] = "app.back", ["begin-back"] = "app.back",
    };
    /// <summary>A control, by its automation id. Null when it has no name.</summary>
    public static string? Control(string? id) => id is not { Length: > 0 } ? null : id.StartsWith("filter-", StringComparison.Ordinal) ? "list.filter" : ById.GetValueOrDefault(id.Split(':')[0]);

    /// <summary>What is chosen in a message's menu.</summary>
    public static string? Of(Act a) => a switch { Act.Reply => "message.reply", Act.Copy => "message.copy", Act.Forward => "message.forward", Act.Edit => "message.edit", Act.Pin or Act.Unpin => "message.pin", Act.Select => "message.select", Act.Save => "message.download", Act.Info or Act.Inspect or Act.Edits or Act.Reactions => "message.info", Act.Delete => "message.delete", _ => null };

    /// <summary>What a message that is sent is made of.</summary>
    public static IEnumerable<string> In(Outgoing o)
    {
        if (!o.Text.IsBlank()) yield return "text";
        foreach (var k in o.Attachments.Select(a => a.Sticker is not null ? "sticker" : a.Gif is not null ? "gif" : a.Voice ? "voice_note" : a.Kind is "image" or "video" ? "photo" : "file").Distinct()) yield return k;
    }

    /// <summary>All of them, for the test.</summary>
    public static IEnumerable<string> Screens => Places.Values.Concat(Inside.Values).Concat(OfSilicon.Values).Concat(["chat", "chat_group", "chat_person"]);
    public static IEnumerable<string> Controls => ById.Values.Append("list.filter").Concat(Enum.GetValues<Act>().Select(Of).OfType<string>());
}
