namespace Beetle.Core;

/// <summary>
/// What is agreed to before a first call, in the same words in every Beetle. A silicon's voice is OpenAI's, so a person's
/// camera may reach it only once they said yes to these words, in this app. The yes is kept with the notice's number, for
/// the account that gave it: new words get a new number, and everybody is asked again.
/// </summary>
public sealed class CallNotice(Hub hub)
{
    public const int Today = 3;
    /// <summary>Said first to somebody who agreed to an older notice.</summary>
    public const string Changed = "This has changed: silicons can now see video and shared screens on calls.";
    public const string Recorded = "Silicon Ring records and transcribes every call. Everyone on it can play it back and read the transcript. Video is not recorded.";
    public const string Heard = "Deepgram transcribes what is said. When a silicon is on the call, OpenAI hears it, and sees your video while your camera is on, or the screen you share.";

    private string? Account => hub.Session.Current?.Name;

    /// <summary>Whoever is signed in now agreed to today's notice. Read at each request, never remembered.</summary>
    public bool Agreed => hub.Prefs["call_notice"].Number == Today && Account is { } me && hub.Prefs["call_notice_by"].Text == me;
    /// <summary>They agreed to an older notice, which said nothing of a shared screen, or not even of video.</summary>
    public bool Before => hub.Prefs.On("recording_consent") || (hub.Prefs["call_notice"].Number is > 0 and < Today && Account is { } me && hub.Prefs["call_notice_by"].Text == me);

    internal void Agree()
    {
        if (Account is not { } me) return;
        hub.Prefs["call_notice_by"] = me;
        hub.Prefs["call_notice"] = Today;
    }

    /// <summary>As if neither notice had ever been shown.</summary>
    public void AskAgain() { foreach (var k in new[] { "call_notice", "call_notice_by", "recording_consent" }) hub.Prefs[k] = J.Null; }
}
