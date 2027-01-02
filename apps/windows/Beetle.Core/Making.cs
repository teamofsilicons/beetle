using System.Diagnostics;

namespace Beetle.Core;

/// <summary>
/// The two long requests that make a silicon: its account and files, then its deploy. Each can take minutes, and Beetle
/// goes on with them when the line drops or an app stops waiting. So the app waits as long as they take, and when no
/// answer comes it looks at what there is by then and asks again, which joins what runs (server/making.js): never one
/// from the start. Apple's Making.swift, Android's Making.kt and web/making.js do the same.
/// </summary>
/// <param name="ask">One request: method, path, body, and how many seconds it may take.</param>
public sealed class Making(Func<string, string, J?, int, Task<J>> ask, Action<string>? said = null, Func<double, Task>? wait = null, Func<double>? now = null)
{
    /// <summary>Said beside the step while Beetle can't be reached.</summary>
    public const string Trying = "No connection. Trying again…";
    /// <summary>How long until it looks again, how long it goes on with no answer at all, and how long it waits altogether.</summary>
    public const double Every = 2.5, Alone = 60, Most = 15 * 60;
    private const int Soon = 45, Long = 900;

    private static readonly Stopwatch Since = Stopwatch.StartNew();
    private readonly Func<double, Task> _wait = wait ?? (s => Task.Delay(TimeSpan.FromSeconds(s)));
    private readonly Func<double> _now = now ?? (() => Since.Elapsed.TotalSeconds);
    /// <summary>What was asked for and never answered: it may be done all the same.</summary>
    private readonly HashSet<string> _open = [];

    /// <summary>Nothing was refused, no answer came: asked again, it goes on from where it stopped.</summary>
    public static bool Unfinished(ApiError e) => e.Code is "lost" or "slow";

    /// <summary>The silicon, once its account is there.</summary>
    public Task<J> Account(string handle, J form) => Until("make " + handle, async () =>
    {
        try { var s = await ask("GET", $"/api/silicons/{handle.Enc()}", null, Soon); return s.S("stage") == "setup" && s.S("role") == "custodian" ? s : null; }
        catch (ApiError e) when (e.Status == 404) { return null; }
    }, () => ask("POST", "/api/silicons", form, Long));

    /// <summary>The answer of its deploy. `was` is when it was deployed before, if it ever was.</summary>
    public Task<J> Deploy(string handle, string? was) => Until("deploy " + handle, async () =>
    {
        var s = await ask("GET", $"/api/silicons/{handle.Enc()}", null, Soon);
        return s.S("stage") == "deployed" && s.So("deployedAt") != was ? J.Obj(("ok", true), ("silicon", s)) : null;
    }, () => ask("POST", $"/api/silicons/{handle.Enc()}/deploy", J.Obj(), Long));

    private async Task<J> Until(string what, Func<Task<J?>> look, Func<Task<J>> go)
    {
        var began = _now();
        double? silent = null;                                   // since when nothing answers
        while (true)
        {
            try
            {
                if (_open.Contains(what))
                {
                    var there = await look();
                    silent = null;
                    said?.Invoke("");
                    if (there is not null) { _open.Remove(what); return there; }
                }
                var answer = await go();
                _open.Remove(what);
                said?.Invoke("");
                return answer;
            }
            catch (ApiError e) when (NoAnswer(e) || e.Code == "busy")
            {
                _open.Add(what);
                var t = _now();
                if (e.Code == "busy") { silent = null; said?.Invoke(""); } else { silent ??= t; said?.Invoke(Trying); }
                if (t - silent >= Alone) { said?.Invoke(""); throw new ApiError(0, "lost", "Can’t reach Beetle right now.", "Check your connection, then try again. It goes on from where it stopped."); }
                if (t - began >= Most) throw new ApiError(0, "slow", "This is taking longer than usual.", "Try again in a while. It goes on from where it stopped.");
            }
            await _wait(Every);
        }
    }

    /// <summary>The line dropped, or something between here and Beetle gave up waiting for it (its own answers have words).</summary>
    private static bool NoAnswer(ApiError e) => e.Offline || e.Status >= 502 && e.Code == $"http_{e.Status}";
}
