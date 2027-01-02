namespace Beetle.Core.Org;

public enum Tone { Plain, Good, Bad }

/// <summary>
/// An id while it is typed: its letters are looked at at once, and whether it is free is asked a moment after the last key. An
/// answer about what stood there before is dropped. A page draws <see cref="Says"/> under the field, in the colour of <see cref="Tone"/>.
/// </summary>
/// <param name="free">Asks whether it can be had: {available, why, ideas}. Null: only its letters are looked at.</param>
/// <param name="hint">What stands under it when there is nothing else to say.</param>
/// <param name="wait">How long after the last key.</param>
public sealed class IdAsk(Func<string, Task<J>>? free = null, string hint = "", TimeSpan? wait = null)
{
    private readonly TimeSpan _wait = wait ?? TimeSpan.FromMilliseconds(400);
    private readonly string _hint = hint;
    private int _turn;

    public string Value { get; private set; } = "";
    /// <summary>It was typed, so a name above it doesn't change it any more.</summary>
    public bool Typed { get; set; }
    public bool Ok { get; private set; }
    public Tone Tone { get; private set; }
    public string Says { get; private set; } = hint;
    /// <summary>Others that are free.</summary>
    public IReadOnlyList<string> Ideas { get; private set; } = [];
    /// <summary>It couldn't be asked: <see cref="Look"/> tries again.</summary>
    public bool Missed { get; private set; }
    public event Action? Changed;

    private void Tell(bool ok, Tone tone, string says, IReadOnlyList<string>? ideas = null, bool missed = false)
    {
        (Ok, Tone, Says, Ideas, Missed) = (ok, tone, says, ideas ?? [], missed);
        Changed?.Invoke();
    }

    /// <summary>By the keyboard. What can't be in an id is left out.</summary>
    public void Type(string typed) { Typed = true; Value = OrgId.Clean(typed); _ = Look(_wait); }
    /// <summary>From a name, an idea or what was kept.</summary>
    public void Put(string? value, bool soon = false) { var to = (value ?? "").ToLowerInvariant(); if (to == Value && Ok) return; Value = to; _ = Look(soon ? _wait : null); }
    public void Pick(string idea) { Typed = true; Put(idea); }
    /// <summary>What was said of it where it was sent.</summary>
    public void Refuse(string why) { _turn++; Tell(false, Tone.Bad, why); }

    public async Task Look(TimeSpan? after = null)
    {
        var mine = ++_turn;
        var v = Value;
        if (v.Length == 0) { Tell(false, Tone.Plain, _hint); return; }
        if (!OrgId.Valid(v)) { Tell(false, v.Length < 3 ? Tone.Plain : Tone.Bad, OrgId.Rule); return; }
        if (free is null) { Tell(true, Tone.Plain, _hint); return; }
        Tell(false, Tone.Plain, "Checking…");
        if (after is { } t) await Task.Delay(t);
        if (mine != _turn) return;
        J got;
        try { got = await free(v); }
        catch (ApiError e)
        {
            if (mine != _turn) return;
            if (e.Status is >= 400 and < 500 and not 429) Tell(false, Tone.Bad, e.Saying); else Tell(false, Tone.Plain, "Couldn’t check.", missed: true);
            return;
        }
        if (mine != _turn) return;
        if (got.B("available")) Tell(true, Tone.Good, $"{v} is free. {_hint}".Trim());
        else Tell(false, Tone.Bad, got.Said("why") ?? $"{v} is taken.", got.Strings("ideas"));
    }
}
