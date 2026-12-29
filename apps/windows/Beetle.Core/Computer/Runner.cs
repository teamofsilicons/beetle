using System.Collections;
using System.Text;
using System.Text.RegularExpressions;

namespace Beetle.Core.Computer;

public enum Stage { Asking, Starting, Running, Done, Failed, Refused, Stopped }

/// <summary>One job or terminal, from the asking to the end.</summary>
public sealed class Item(Job job, OutputLog? output = null)
{
    public Job Job { get; internal set; } = job;
    public string Id => Job.Id;
    public Who Silicon => Job.Silicon;
    public bool IsTerminal => Job.IsTerminal;
    public Stage Stage { get; internal set; } = Stage.Starting;
    public OutputLog Output { get; } = output ?? new();
    public DateTimeOffset At { get; } = DateTimeOffset.Now;
    public DateTimeOffset? Started { get; internal set; }
    public DateTimeOffset? Ended { get; internal set; }
    public int? Exit { get; internal set; }
    public string? Error { get; internal set; }
    public string Name { get; internal set; } = job.Args.Said("name") ?? "Terminal";
    public string Cwd { get; internal set; } = "";
    /// <summary>Where the path in it really leads, when that is somewhere else than it says.</summary>
    public string? Leads { get; internal set; }
    public string Shell { get; internal set; } = "";
    public int Cols { get; internal set; } = Math.Clamp(job.Args.Io("cols") ?? 120, 20, 500);
    public int Rows { get; internal set; } = Math.Clamp(job.Args.Io("rows") ?? 32, 5, 300);
    /// <summary>Kept to the picked folders by Windows.</summary>
    public IReadOnlyList<string>? Confined { get; internal set; }
    /// <summary>The person took it over, or paused it: a silicon only reads.</summary>
    public bool Held { get; internal set; }
    public bool? Busy { get; internal set; }
    public bool Waiting { get; internal set; }
    public bool Secret { get; internal set; }
    public string? Program { get; internal set; }
    public (long Done, long? Total)? Progress { get; internal set; }

    public bool Over => Stage is Stage.Done or Stage.Failed or Stage.Refused or Stage.Stopped;
    public bool Live => Stage is Stage.Running;
    /// <summary>One the person opened for themself. Beetle's server knows nothing of it.</summary>
    public bool Own => Silicon.Id.Length == 0;

    internal IRunning? Run;
    internal bool Yes;                         // the person said yes to this one
    internal bool Under;                       // it goes by what was chosen for its part, and ends when that is taken back
    internal string? Of;                       // whose account it came for
    internal readonly CancellationTokenSource Stop = new();
    internal readonly SortedDictionary<int, (string Text, List<string> Keys)> Inputs = [];
    internal int Typed;
    internal long TypedAt;                     // how much it had printed when something was typed last, and when that was
    internal DateTimeOffset TypedWhen = DateTimeOffset.Now;
    internal bool Entered, Prompted;           // that ended with enter; its shell's prompt was seen before
    internal long Have;
    internal J Said = J.Obj();                 // what Beetle has heard of its state
    internal J? Result;
    internal bool Talking, More, Told, Looking;
    internal int? Code;
    internal bool Heard;                       // Beetle has had an answer of this PC's about it
    internal bool Finished;                    // the program is over, its last output may still be on its way
    internal DateTimeOffset Changed = DateTimeOffset.Now;
}

/// <summary>
/// The silicons' jobs on this PC. Everything Beetle sends is looked at by the <see cref="Gate"/> before it
/// starts, and nothing starts before Beetle said to go on. Stopping, or taking a permission back, ends what
/// runs there and then. What runs goes on while the connection is away, and says the rest when it is back.
/// </summary>
public sealed class Runner
{
    private readonly Api _api;
    private readonly Permissions _may;
    private readonly Gate _gate;
    private readonly Folders _folders;
    private readonly JobLog _log;
    private readonly IPc _pc;
    private readonly string _device;
    private readonly SynchronizationContext? _home = SynchronizationContext.Current;
    private readonly Dictionary<string, Item> _items = [];

    /// <summary>How often a terminal is looked at, and how long quiet means settled.</summary>
    public TimeSpan Look { get; init; } = TimeSpan.FromMilliseconds(120);
    public TimeSpan Settle { get; init; } = TimeSpan.FromMilliseconds(150);
    /// <summary>Quiet for this long is taken as settled also where nothing on the screen says so.</summary>
    public TimeSpan Sure { get; init; } = TimeSpan.FromMilliseconds(900);
    public TimeSpan Retry { get; init; } = TimeSpan.FromSeconds(3);
    /// <summary>So many things of one silicon wait for an answer, and no more.</summary>
    private const int MostWaiting = 3;

    public event Action? Changed;
    /// <summary>Something waits for the person's tap.</summary>
    public event Action<Item>? Asked;
    public event Action<Item>? Ended;
    /// <summary>More came out of a terminal or a command.</summary>
    public event Action<Item, string>? Printed;

    public Runner(Api api, Permissions may, Gate gate, Folders folders, JobLog log, IPc pc, string device)
    {
        (_api, _may, _gate, _folders, _log, _pc, _device) = (api, may, gate, folders, log, pc, device);
        _may.Changed += () => Post(CheckAgain);
    }

    private void Post(Action a) { if (_home is null || SynchronizationContext.Current == _home) a(); else _home.Post(_ => a(), null); }

    public IReadOnlyList<Item> Items => _items.Values.OrderByDescending(i => i.At).ToList();
    public IReadOnlyList<Item> Waiting => _items.Values.Where(i => i.Stage == Stage.Asking).OrderBy(i => i.At).ToList();
    public IReadOnlyList<Item> Running => _items.Values.Where(i => i.Live && !i.Own).OrderBy(i => i.At).ToList();
    public Item? Find(string id) => _items.GetValueOrDefault(id);

    private string At(Item i) => $"/api/phone/devices/{_device.Enc()}/{(i.IsTerminal ? "terminals" : "jobs")}/{i.Id.Enc()}";

    // ---------- what Beetle sends ----------

    public void On(J e)
    {
        switch (e.Type)
        {
            case "resume": Resume(e); break;
            case "job": Take(Job.From(e)); break;
            case "terminal.open": Take(Job.Open(e)); break;
            case "allowed": if (Find(e.S("id")) is { } a) OnPhone(a); break;
            case "terminal.input": if (Find(e.S("id")) is { Over: false } t) { Queue(t, e); TypeNext(t); } break;
            case "terminal.size": if (Find(e.S("id")) is { Live: true } s) Resize(s, e.Io("cols") ?? s.Cols, e.Io("rows") ?? s.Rows, false); break;
            case "cancel": case "terminal.close":
                if (Find(e.S("id")) is { Over: false } c) End(c, Stage.Stopped, e.S("why") switch { "revoked" => "It is not allowed any more.", "expired" => "Nobody answered.", "timeout" => "It took too long.", _ => "Stopped." });
                break;
        }
    }

    private void Resume(J e)
    {
        var known = e["jobs"].Items.Concat(e["terminals"].Items).ToDictionary(x => x.S("id"), x => x);
        foreach (var i in _items.Values.Where(i => !i.Own && !i.Told).ToList())
        {
            if (known.TryGetValue(i.Id, out var k)) { i.Have = k.Lo("have") ?? i.Have; i.Said = J.Obj(); Talk(i); }
            // Stopped while this PC was out of reach. One that Beetle never heard about from here is only new to it, and goes on.
            else if (!i.Over && i.Heard) { i.Told = true; End(i, Stage.Stopped, "Stopped while this PC was offline."); }
        }
        foreach (var (id, k) in known)
            if (Find(id) is null && k.S("state") is "running" or "open")
                _ = Quietly(_api.Post($"/api/phone/devices/{_device.Enc()}/{(k.Has("input") ? "terminals" : "jobs")}/{id.Enc()}", J.Obj(("state", k.Has("input") ? "closed" : "stopped"), ("error", "Beetle was started again on that PC."))));
    }

    private void Take(Job job)
    {
        if (Find(job.Id) is { } had) { had.Said = J.Obj(); if (job.Approved == "phone") OnPhone(had); Talk(had); return; }
        var i = new Item(job) { Have = job.Have, Of = _log.Now };
        _items[job.Id] = i;
        Trim();
        _ = First(i);
    }

    private async Task First(Item i)
    {
        var r = _gate.Check(i.Job);
        if (r.Verdict == Verdict.Refuse) { End(i, Stage.Refused, r.Reason); return; }
        if (i.Job.Kind == "open" && i.Job.Args.Said("url") is null)
        {
            // A name in the Start menu leads where a shortcut says, and anybody's program can put one there.
            try { i.Job = i.Job with { Really = await _pc.Leads(i.Job, i.Stop.Token) }; }
            catch (PcException e) { End(i, Stage.Failed, e.Message); return; }
            catch (OperationCanceledException) { return; }
            if (i.Over) return;
            r = _gate.Check(i.Job);
            if (r.Verdict == Verdict.Refuse) { End(i, Stage.Refused, r.Reason); return; }
        }
        Place(i, r);
        i.Under = r.Grant is not null;
        if (i.Job.Kind == "ui.act") i.Job = i.Job with { On = _pc.Meant(i.Job) };
        if (i.Job.Part == Parts.Files) i.Leads = _folders.Leads(i.Job.Args.S("path"));
        if (r.Verdict == Verdict.Run) { _ = Begin(i); return; }
        i.Stage = Stage.Asking;
        Note(i, "asked");
        if (i.Job.Approved == "phone" && OnPhone(i)) return;
        if (_items.Values.Count(x => x != i && x.Stage == Stage.Asking && x.Silicon.Id == i.Silicon.Id) >= MostWaiting) { End(i, Stage.Refused, "They have not answered yet."); return; }
        Talk(i);
        Asked?.Invoke(i);
        Changed?.Invoke();
    }

    /// <summary>The tap was on their phone. It counts only when they said, here, that it may, and only for what was all to be seen there.</summary>
    private bool OnPhone(Item i)
    {
        if (i.Stage != Stage.Asking || !_may.PhoneAsks || i.Job.Really is not null || i.Job.On is not null || i.Leads is not null) return false;
        Note(i, "allowed on their phone");
        i.Yes = true;
        _ = Begin(i);
        return true;
    }

    // The list does not grow for ever; the log keeps all of it.
    private void Trim() { foreach (var i in _items.Values.Where(i => i.Told && i.Over).OrderByDescending(i => i.At).Skip(200).ToList()) _items.Remove(i.Id); }

    /// <summary>The person's answer to what waits, given in Beetle's own window on this PC.</summary>
    public void Answer(Item i, bool yes)
    {
        if (i.Stage != Stage.Asking) return;
        Note(i, yes ? "allowed" : "not allowed");
        i.Yes = yes;
        if (yes) _ = Begin(i); else End(i, Stage.Refused, "They said no.");
    }

    /// <summary>They chose how far a part goes: what they let go on before that goes by it from now on, and what waits and needs no answer any more goes ahead.</summary>
    public void Chosen(Who silicon, string part)
    {
        foreach (var i in _items.Values.Where(i => !i.Over && !i.Own && i.Silicon.Id == silicon.Id && i.Job.Part == part).ToList())
        {
            i.Under = true;
            // Beetle said to ask by what was chosen before.
            if (i.Stage == Stage.Asking && _gate.Check(i.Job with { AsksThere = false, Choice = null }).Verdict == Verdict.Run) Answer(i, true);
        }
    }

    /// <summary>Whether it may go on, and how far, as things are chosen now: looked at again after everything it waited for.</summary>
    private bool Still(Item i)
    {
        if (i.Over) return false;
        var r = _gate.Check(i.Job);
        if (r.Verdict == Verdict.Refuse) { End(i, Stage.Refused, r.Reason); return false; }
        if (r.Verdict == Verdict.Ask && !i.Yes) { End(i, Stage.Refused, "It takes their yes now. Ask once more."); return false; }
        if (i.Yes && !ReferenceEquals(i.Job.On, _pc.Meant(i.Job))) { End(i, Stage.Refused, "What it was shown has changed. Ask once more."); return false; }
        Place(i, r);
        return true;
    }

    private void Place(Item i, Ruling r) => (i.Confined, i.Cwd) = (r.Confine, _folders.Place(i.Job.Folder ?? r.Grant?.Folders.FirstOrDefault() ?? "~") ?? _folders.Home);

    private async Task Begin(Item i)
    {
        if (!Still(i)) return;
        i.Stage = Stage.Starting;
        Changed?.Invoke();
        // A yes is not lost: it waits for Beetle as long as it takes. One that ended meanwhile is told so in the answer.
        for (;;)
        {
            try
            {
                var go = await _api.Post(At(i), J.Obj(("state", i.IsTerminal ? "open" : "running")), i.Stop.Token);
                i.Heard = true;
                if (i.Over) return;
                if (!go.B("go")) { i.Told = true; End(i, Stage.Stopped, "Stopped."); return; }
                i.Have = go.Lo("have") ?? i.Have;
                break;
            }
            catch (OperationCanceledException) { return; }
            catch (ApiError e) when (e.Soft) { if (await Task.Delay(Retry, i.Stop.Token).ContinueWith(t => t.IsCanceled)) return; }
            catch (ApiError e) { i.Told = true; End(i, Stage.Failed, e.Message); return; }
        }
        if (!Still(i)) return;
        i.Stage = Stage.Running;
        i.Started = DateTimeOffset.Now;
        i.Said = J.Obj(("state", "running"));
        Note(i, "started");
        Changed?.Invoke();
        if (i.Job.Timeout is > 0 and var limit) _ = Limit(i, TimeSpan.FromSeconds(limit));
        try
        {
            if (i.IsTerminal || i.Job.IsCommand)
            {
                // A big folder takes a while to be made ready, and other ones may be picked meanwhile.
                for (IReadOnlyList<string>? ready = []; !Same(ready, i.Confined);)
                {
                    await _pc.Ready(ready = i.Confined, i.Stop.Token);
                    if (!Still(i)) return;
                }
                Launch(i);
            }
            else { await Do(i); }
        }
        catch (PcException e) { End(i, Stage.Failed, e.Message); }
        catch (ApiError e) { End(i, Stage.Failed, e.Saying); }
        catch (OperationCanceledException) { }
        catch (UnauthorizedAccessException) { End(i, Stage.Failed, Kept(i) ?? "Windows doesn’t let Beetle do that there."); }
        // A folder that Windows protects can also look as if it were not there.
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException) { End(i, Stage.Failed, Kept(i) ?? e.Message); }
        catch (Exception e) when (e is IOException or InvalidOperationException or ArgumentException or NotSupportedException or System.ComponentModel.Win32Exception) { End(i, Stage.Failed, e.Message); }
    }

    private string? Kept(Item i) => i.Job.Part == Parts.Files && _folders.Real(i.Job.Args.S("path")) is { } p ? _pc.Kept(i.Job, p) : null;

    private static bool Same(IReadOnlyList<string>? a, IReadOnlyList<string>? b) => a is null ? b is null : b is not null && a.SequenceEqual(b);

    private async Task Limit(Item i, TimeSpan after)
    {
        try { await Task.Delay(after, i.Stop.Token); } catch (OperationCanceledException) { return; }
        End(i, Stage.Failed, $"It took longer than {When.Length(after)}, so it was stopped.");
    }

    // ---------- commands and terminals ----------

    private void Launch(Item i)
    {
        var script = i.Job.Kind == "script.run";
        var name = script ? "powershell" : Gate.Shell(i.Job.Args.Said("shell")) ?? "";
        var shell = _pc.ShellPath(name) ?? throw new PcException(name.Length == 0 ? "No shell was found on this PC." : $"{name} is not installed on this PC.");
        i.Shell = shell;
        var env = Environment.GetEnvironmentVariables().Cast<DictionaryEntry>().Select(e => new KeyValuePair<string, string>((string)e.Key, (string?)e.Value ?? ""));
        var launch = new Launch(shell, i.IsTerminal ? null : script ? i.Job.Args.S("text") : i.Job.Args.S("command"), i.Job.Args.So("stdin"), i.Cwd, i.Confined, SafeEnvironment.For(env, _may.Passed), i.IsTerminal, i.Cols, i.Rows) { Reaches = script };
        i.Run = _pc.Start(launch, s => { i.Output.Add(s); if (!i.Own) _log.Print(i.Id, s, i.Of); Post(() => { i.Changed = DateTimeOffset.Now; Printed?.Invoke(i, s); Talk(i); }); },
            code => Post(() => { i.Code = code; i.Finished = true; if (!i.Over) End(i, i.IsTerminal ? Stage.Stopped : code == 0 ? Stage.Done : Stage.Failed, null, code); }));
        if (i.Over) i.Run.Kill();
        if (i.IsTerminal) { _ = Watch(i); TypeNext(i); }
    }

    private static readonly Regex Escapes = new(@"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[PX^_].*?\x1b\\|\x1b[ -/]*[0-~]|[\x00-\x08\x0b-\x1f\x7f]", RegexOptions.Singleline | RegexOptions.CultureInvariant);
    public static string Plain(string s) => Escapes.Replace(s.Replace("\r\n", "\n"), "");
    // Windows' own console tells nobody that what is typed is hidden, so the words on the line have to. When in doubt it is one.
    private const string Hidden = @"password|passphrase|passcode|verification code|one-time (pass)?code|\bPIN\b|\b(otp|2fa|mfa)\b|credentials?|recovery (code|key)|(api|access|private|secret|encryption) key|passwort|kennwort|mot de passe|contraseña|senha|wachtwoord|parola|hasło|пароль|密码|密碼|パスワード|비밀번호|암호";
    private static readonly Regex AsksSecret = new($@"({Hidden}|secret|token)[^\n]{{0,80}}[:?：][\s*•●]*$|({Hidden})\s*$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex AsksInput = new(@"([?:>\]\)]|\by/n\b.*|press any key.*|continue.*)\s*$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    // PowerShell's and cmd's, those of Linux's shells, and the marks people put in their own.
    private static readonly Regex Prompt = new(@"^\s*(\([^)\n]{1,60}\)\s*)?(PS [^>\n]*>|[A-Za-z]:\\[^<>|""\n]*>|[\w.-]+@[\w.-]+:[^\n$#]*[$#](?=\s|$)|(?<own>[^\n]{0,80}[❯➜λ»])(?=\s|$))(?<typed>[^\n]*)$", RegexOptions.CultureInvariant);

    public static string LastLine(string printed) { var t = Plain(printed); var n = t.TrimEnd('\n', ' ').LastIndexOf('\n'); return t[(n + 1)..]; }
    /// <summary>Whether what was printed last asks for something only its owner should type.</summary>
    public static bool WantsSecret(string printed) => Asks(LastLine(printed), true);
    // Programs draw their menus with the marks of people's own prompts: with one running, such a mark is no prompt.
    private static bool AtPrompt(Match at, bool running) => at.Success && !(running && at.Groups["own"].Success);
    private static bool Asks(string line, bool running) => AsksSecret.IsMatch(line) && !AtPrompt(Prompt.Match(line), running);
    private static string? ProgramIn(Item i) { try { return i.Run?.Program(); } catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception) { return null; } }
    public static bool WantsInput(string printed) { var l = LastLine(printed); return !l.EndsWith('\n') && AsksInput.IsMatch(l); }

    /// <summary>The line the cursor is on, as it is seen: Windows draws a terminal again in parts, so the last thing printed need not be it.</summary>
    internal static string Line(Item i)
    {
        var s = new TermScreen(i.Cols, i.Rows, 0);
        s.Write(i.Output.Tail(8000));
        var y = s.Y;
        var line = s.TextOf(y);
        while (y > 0 && s.Line(y - 1)[^1].Text is not null) line = s.TextOf(--y) + line;
        return line;
    }

    /// <summary>Says how a terminal is doing: whether something runs in it, asks for input, or for a password.</summary>
    private async Task Watch(Item i)
    {
        if (i.Looking) return;
        i.Looking = true;
        (long End, int Cols, string Line) seen = (-1, 0, "");
        while (!i.Over)
        {
            try { await Task.Delay(Look, i.Stop.Token); } catch (OperationCanceledException) { return; }
            if (i.Over || i.Run is null) return;
            var still = DateTimeOffset.Now - i.Changed;
            // While it prints there is nothing to say of it.
            if (still < Settle && DateTimeOffset.Now - i.TypedWhen < Sure) continue;
            if (seen.End != i.Output.End || seen.Cols != i.Cols) seen = (i.Output.End, i.Cols, Line(i));
            var line = seen.Line;
            var program = ProgramIn(i);
            var at = Prompt.Match(line);
            var prompt = AtPrompt(at, program is not null);
            var was = (i.Busy, i.Waiting, i.Secret, i.Program);
            i.Program = program;
            i.Secret = Asks(line, program is not null);
            if (prompt && program is null) i.Prompted = true;
            // Quiet for a moment, or a server that never is.
            if (still >= Settle || !prompt && DateTimeOffset.Now - i.TypedWhen >= Sure)
            {
                // What stood there before the last thing typed says nothing of what that did.
                var answered = still >= Sure || i.Output.End > i.TypedAt && !(i.Entered && at.Groups["typed"].Value.Trim().Length > 0);
                bool? busy = !answered ? null : prompt ? false : program is not null || i.Prompted || i.Secret ? true : still >= Sure ? false : null;
                if (busy is not null || i.Secret) i.Busy = busy ?? true;
                i.Waiting = i.Busy == true && (i.Secret || WantsInput(line));
            }
            if (was == (i.Busy, i.Waiting, i.Secret, i.Program)) continue;
            TypeNext(i);
            Talk(i);
            Changed?.Invoke();
        }
    }

    private static void Queue(Item i, J e)
    {
        var n = e.I("n");
        if (n > i.Typed) i.Inputs[n] = (e.S("text"), e.Strings("keys"));
    }

    private static readonly string[] Always = ["ctrl-c", "ctrl-d", "esc"];

    // In order, one by one, and nothing while the person has the terminal. What comes while it asks for
    // a password is never typed, then or later: it was not meant for what comes after it.
    private void TypeNext(Item i)
    {
        while (i.Live && i.Run is not null && i.Inputs.Count > 0)
        {
            var (n, x) = i.Inputs.First();
            if (n <= i.Typed) { i.Inputs.Remove(n); continue; }
            if (i.Held) break;
            i.Inputs.Remove(n);
            i.Typed = n;
            if ((x.Text.Length > 0 || x.Keys.Any(k => !Always.Contains(k))) && (i.Secret = Asks(Line(i), ProgramIn(i) is not null)))
            {
                (i.Busy, i.Waiting) = (true, true);
                Note(i, "not typed", "It asks for a password.");
                Talk(i);
                continue;
            }
            if (Gate.Raised(x.Text) is { } no)
            {
                Note(i, "not typed", x.Text);
                var said = $"\r\n[Beetle] {no}\r\n";
                i.Output.Add(said);
                Printed?.Invoke(i, said);
            }
            else
            {
                Note(i, "typed", x.Text + (x.Keys.Count > 0 ? $" [{string.Join(' ', x.Keys)}]" : ""));
                i.Run.Write(x.Text.Replace("\r\n", "\r").Replace('\n', '\r') + string.Concat(x.Keys.Select(Keys.Bytes)));
            }
            i.Busy = null;
            i.Waiting = false;
            i.Changed = DateTimeOffset.Now;
            (i.TypedAt, i.TypedWhen, i.Entered) = (i.Output.End, DateTimeOffset.Now, x.Keys.Count > 0 ? x.Keys[^1] == "enter" : x.Text.EndsWith('\n') || x.Text.EndsWith('\r'));
            Talk(i);
        }
    }

    /// <summary>The person types in it themself. From then on it is theirs, until they hand it back.</summary>
    public void Type(Item i, string text)
    {
        if (!i.Live || i.Run is null) return;
        if (!i.Own && !i.Held) Hold(i, true);
        (i.TypedAt, i.TypedWhen, i.Entered) = (i.Output.End, DateTimeOffset.Now, text.EndsWith('\r'));
        (i.Busy, i.Waiting) = (null, false);
        i.Run.Write(text);
        i.Changed = DateTimeOffset.Now;
    }

    public void Hold(Item i, bool held)
    {
        if (i.Over || i.Held == held) return;
        i.Held = held;
        Note(i, held ? "taken over" : "handed back");
        TypeNext(i);
        Talk(i);
        Changed?.Invoke();
    }

    public void Resize(Item i, int cols, int rows, bool tell = true)
    {
        cols = Math.Clamp(cols, 20, 500);
        rows = Math.Clamp(rows, 5, 300);
        if (i.Over || (cols, rows) == (i.Cols, i.Rows)) return;
        (i.Cols, i.Rows) = (cols, rows);
        i.Run?.Resize(cols, rows);
        if (tell) Talk(i);
        Changed?.Invoke();
    }

    /// <summary>A terminal of the person's own.</summary>
    public Item OpenOwn(string? shell = null, string? cwd = null, int cols = 120, int rows = 32)
    {
        var n = _items.Values.Count(x => x.Own && !x.Over) + 1;
        var i = new Item(new Job($"own-{Guid.NewGuid():N}", "terminal", Parts.Terminal, J.Obj(("name", $"Terminal {n}"), ("shell", shell), ("cols", cols), ("rows", rows)), "", new Who("", ""), false, null, true, 0))
        { Stage = Stage.Running, Started = DateTimeOffset.Now, Cwd = _folders.Place(cwd ?? "~") ?? _folders.Home, Told = true };
        _items[i.Id] = i;
        try { Launch(i); } catch (Exception e) when (e is PcException or IOException or System.ComponentModel.Win32Exception) { End(i, Stage.Failed, e.Message); }
        Changed?.Invoke();
        return i;
    }

    /// <summary>Gives a terminal of the person's own to a silicon, which goes on in it from there.</summary>
    public async Task<Item> HandOver(Item own, Who silicon)
    {
        if (_may.For(silicon, Parts.Terminal) is not { } grant) throw new PcException($"Allow {silicon.Label} the terminal on this PC first.");
        if (grant.Level == Level.Folders) throw new PcException($"{silicon.Label} may change files only in the folders you picked, and this terminal is not kept to them.");
        var handle = silicon.Id.StartsWith("si:", StringComparison.Ordinal) ? silicon.Id[3..] : silicon.Id;
        var r = await _api.Post($"/api/phone/devices/{_device.Enc()}/terminals", J.Obj(("silicon", handle), ("name", own.Name), ("cwd", own.Cwd), ("shell", own.Shell), ("cols", own.Cols), ("rows", own.Rows)));
        if (r.Said("id") is not { } id) throw new PcException("It ended meanwhile.");
        _items.Remove(own.Id);
        own.Job = own.Job with { Id = id, Silicon = silicon };
        own.Told = false;
        own.Of = _log.Now;
        own.Said = J.Obj(("state", "running"));
        own.Have = r.Lo("have") ?? 0;
        _items[id] = own;
        Note(own, "handed over");
        Talk(own);
        Changed?.Invoke();
        return own;
    }

    // ---------- files, apps, the screen ----------

    private async Task Do(Item i)
    {
        var ct = i.Stop.Token;
        if (i.Job.Part == Parts.Files) i.Result = await FileJob(i, ct);
        else
        {
            var (result, file) = await _pc.Do(i.Job, ct);
            i.Result = result;
            if (file is not null && i.Job.Args.Said("file") is { } id) await SendFile(i, id, new MemoryStream(file), file.Length, ct);
        }
        End(i, Stage.Done, null);
    }

    private string FilePath(string name) => $"/api/phone/devices/{_device.Enc()}/files/{name.Enc()}";

    // Checked when it was asked for, and once more with the file in hand, before anything of it is read or changed: a link may have been put there since.
    private string Checked(Item i)
    {
        if (!Still(i)) throw new OperationCanceledException();
        var p = _folders.Real(i.Job.Args.S("path")) ?? throw new PcException("That is not a file or folder of this PC.");
        return _folders.Shut(p) ? throw new PcException("That is out of reach.") : p;
    }
    private void Same(string found, FileStream? opened = null) { if (!_folders.Is(found, opened?.SafeFileHandle)) throw new PcException("That path leads somewhere else now."); }

    private async Task<J> FileJob(Item i, CancellationToken ct)
    {
        var a = i.Job.Args;
        var p = Checked(i);
        // As it is told: a name on the network is of no use to a silicon, which goes by the drive.
        var at = _folders.Place(a.S("path")) ?? p;
        switch (i.Job.Kind)
        {
            case "file.list":
            {
                if (File.Exists(p)) return J.Obj(("path", at), ("items", J.Arr(Row(new FileInfo(p)))));
                if (!Directory.Exists(p)) throw new PcException($"There is no folder {p}.");
                var rows = new DirectoryInfo(p).EnumerateFileSystemInfos().Where(f => a.B("all") || !f.Name.StartsWith('.') && (f.Attributes & (FileAttributes.Hidden | FileAttributes.System)) == 0)
                    .OrderBy(f => f is FileInfo).ThenBy(f => f.Name, StringComparer.OrdinalIgnoreCase).ToList();
                Same(p);
                return J.Obj(("path", at), ("count", rows.Count), ("items", J.Arr(rows.Take(5000).Select(Row))));
            }
            case "file.read":
            {
                await using var f = new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                Same(p, f);
                var from = Math.Clamp(a.Lo("from") ?? 0, 0, f.Length);
                f.Position = from;
                var b = new byte[Math.Clamp(a.I("length"), 1, 1 << 20)];
                var n = await f.ReadAtLeastAsync(b, b.Length, false, ct);
                var end = n;
                if (from + n < f.Length) while (end > n - 4 && end > 0 && (b[end - 1] & 0xC0) == 0x80) end--;
                if (from + n < f.Length && end > 0 && b[end - 1] >= 0xC0) end--; else end = n;
                if (b.AsSpan(0, n).IndexOf((byte)0) >= 0) return J.Obj(("path", at), ("size", f.Length), ("binary", true));
                return J.Obj(("path", at), ("size", f.Length), ("from", from), ("next", from + end), ("text", Encoding.UTF8.GetString(b, 0, end)));
            }
            case "file.write":
            {
                Directory.CreateDirectory(Path.GetDirectoryName(p)!);
                Same(p);
                // What was in it goes only once it is sure which file this is.
                await using var f = new FileStream(p, a.B("append") ? FileMode.Append : FileMode.OpenOrCreate, FileAccess.Write, FileShare.Read);
                Same(p, f);
                if (!a.B("append")) f.SetLength(0);
                await f.WriteAsync(Encoding.UTF8.GetBytes(a.S("text")), ct);
                return J.Obj(("path", at), ("size", f.Length));
            }
            case "file.push":
            {
                Directory.CreateDirectory(Path.GetDirectoryName(p)!);
                Same(p);
                var tmp = $"{p}.{Guid.NewGuid():N}.part";
                try
                {
                    await using (var f = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write))
                    {
                        Same(tmp, f);
                        var total = a.Lo("size");
                        for (var tries = 0; ; tries++)
                        {
                            var had = f.Length;
                            try { await _api.Download($"{FilePath(a.S("file"))}?from={had}", f, ct, (n, _) => Post(() => Step(i, had + n, total))); break; }
                            catch (ApiError e) when (e.Soft && tries < 20) { await Task.Delay(Retry, ct); }
                        }
                        if (total is { } t && f.Length != t) throw new PcException("The file did not arrive whole.");
                    }
                    if (!Still(i)) throw new OperationCanceledException();
                    Same(p);
                    File.Move(tmp, p, true);
                }
                finally { File.Delete(tmp); }
                return J.Obj(("path", at), ("size", new FileInfo(p).Length));
            }
            case "file.pull":
            {
                if (Directory.Exists(p)) throw new PcException("That is a folder. Pack it into one file first.");
                await using var f = new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                Same(p, f);
                await SendFile(i, a.S("file"), f, f.Length, ct);
                return J.Obj(("path", at), ("size", f.Length));
            }
            default: throw new PcException("This PC does not know that.");
        }
    }

    private static J Row(FileSystemInfo f) => J.Obj(("name", f.Name), ("kind", f.LinkTarget is not null ? "link" : f is DirectoryInfo ? "folder" : "file"), ("size", f is FileInfo { Exists: true } x ? x.Length : null), ("modified", When.Iso(f.LastWriteTimeUtc)));

    private void Step(Item i, long done, long? total)
    {
        var was = i.Progress?.Done ?? 0;
        i.Progress = (done, total);
        if (total is { } t && done < t && done - was < Math.Max(256 << 10, t / 50)) { i.Progress = (was, total); return; }
        Talk(i);
        Changed?.Invoke();
    }

    private async Task SendFile(Item i, string id, Stream f, long total, CancellationToken ct)
    {
        long at = 0;
        for (var tries = 0; ; )
        {
            f.Position = at;
            try
            {
                // In parts, so a broken connection costs little.
                var part = new byte[Math.Min(4 << 20, total - at)];
                await f.ReadExactlyAsync(part, ct);
                var r = await _api.Upload($"{FilePath(id)}?at={at}&total={total}", "application/octet-stream", "", new MemoryStream(part), ct, null, "PUT");
                at = r.Lo("have") ?? at + part.Length;
                tries = 0;
                Step(i, at, total);
                if (at >= total) return;
            }
            catch (ApiError e) when (e.Soft && tries++ < 20) { await Task.Delay(Retry, ct); }
        }
    }

    // ---------- saying it ----------

    private J Now(Item i)
    {
        var j = J.Obj(("state", i.Stage switch { Stage.Asking => "asking", Stage.Running or Stage.Starting => i.IsTerminal ? "open" : "running", _ => null }));
        if (i.IsTerminal && i.Live)
            j = j.Merge(J.Obj(("input", i.Typed), ("held", i.Held), ("waiting", i.Waiting), ("secret", i.Secret), ("busy", i.Busy is { } b ? b : (J?)null), ("program", i.Program), ("cwd", i.Cwd), ("cols", i.Cols), ("rows", i.Rows)));
        if (i.Progress is { } p) j = j.With("progress", J.Obj(("done", p.Done), ("total", p.Total)));
        return j;
    }

    // One at a time for each item: what is new of it, until Beetle has all of it.
    private async void Talk(Item i)
    {
        if (i.Told || i.Own || i.Stage == Stage.Starting) return;
        i.More = true;
        if (i.Talking) return;
        i.Talking = true;
        try
        {
            while (i.More && !i.Told)
            {
                i.More = false;
                var now = Now(i);
                // With each thing typed Beetle forgets whether it is busy, and wants to hear it again, the same or not.
                if (i.IsTerminal && !i.Said["input"].Equals(now["input"])) i.Said = i.Said.With("busy", null).With("waiting", null);
                var body = J.Obj(now.Fields.Where(f => !i.Said[f.Key].Equals(f.Value)));
                var began = i.Started is not null;
                long next = i.Have;
                if (began && i.Have < i.Output.End)
                {
                    var (from, text, to) = i.Output.Read(i.Have);
                    body = body.With("seq", from).With("output", text);
                    if (from > i.Have) body = body.With("gap", true);
                    next = to;
                    if (to < i.Output.End) i.More = true;
                }
                var last = i.Over && !i.More;
                if (last)
                {
                    if (i.Result is { } r) body = body.With("result", r);
                    body = body.Merge(J.Obj(("state", i.Stage switch { Stage.Done => "done", Stage.Failed => "failed", Stage.Refused => "refused", _ => i.IsTerminal ? "closed" : "stopped" }), ("exit", i.Exit), ("error", i.Error)));
                }
                if (body.Fields.Count == 0) continue;
                try
                {
                    var a = await _api.Post(At(i), body);
                    i.Heard = true;
                    i.Said = i.Said.Merge(now);
                    if (last) { i.Told = true; break; }
                    if (a.Lo("have") is { } have) { if (have < next && next > i.Have) i.More = true; i.Have = Math.Max(have, 0); }
                    if (!a.B("go") && !i.Over) { i.Told = true; End(i, Stage.Stopped, "Stopped."); }
                }
                catch (ApiError e) when (e.Soft) { i.More = true; await Task.Delay(Retry); }
                catch (ApiError e) when (e.Status is 401 or 403 or 404) { i.Told = true; if (!i.Over) End(i, Stage.Stopped, e.Message); }
                catch (ApiError) { i.Told = i.Over; break; }
            }
        }
        finally { i.Talking = false; }
    }

    // ---------- the end ----------

    private void End(Item i, Stage how, string? why, int? exit = null)
    {
        if (i.Over) return;
        i.Stage = how;
        i.Error = why;
        i.Exit = exit;
        i.Ended = DateTimeOffset.Now;
        i.Busy = null;
        i.Waiting = i.Secret = false;
        i.Stop.Cancel();
        try { if (exit is null) i.Run?.Kill(); } catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception) { }
        Note(i, how switch { Stage.Done => "done", Stage.Failed => "failed", Stage.Refused => "refused", _ => "stopped" }, null, J.Obj(("exit", exit), ("why", why)));
        Talk(i);
        Ended?.Invoke(i);
        Changed?.Invoke();
    }

    public void StopIt(Item i) => End(i, Stage.Stopped, "They stopped it on this PC.");

    /// <summary>Everything silicons have going on this PC, ended now.</summary>
    public void StopAll(string why = "They stopped everything on this PC.") { foreach (var i in _items.Values.Where(i => !i.Over && !i.Own).ToList()) End(i, Stage.Stopped, why); }
    /// <summary>The person's own terminals too: Beetle is closing.</summary>
    public void CloseAll() { foreach (var i in _items.Values.Where(i => !i.Over).ToList()) End(i, Stage.Stopped, "Beetle was closed on this PC."); }

    /// <summary>They signed out, and somebody else may be next at this PC: nothing that was done here is to be seen by them.</summary>
    public void Forget() { CloseAll(); _items.Clear(); Changed?.Invoke(); }

    /// <summary>After any change of what is allowed: what may not go on ends here, whatever the server says.</summary>
    public void CheckAgain()
    {
        foreach (var i in _items.Values.Where(i => !i.Over && !i.Own).ToList())
        {
            var how = i.Stage == Stage.Asking ? Stage.Refused : Stage.Stopped;
            if (_may.Denied(i.Silicon, i.Job.Part)) { End(i, how, Gate.Denied(i.Job.Part)); continue; }
            if (_may.For(i.Silicon, i.Job.Part) is not { } grant)
            {
                // One that came before anything was chosen has only the answer to itself to go by.
                if (i.Under || _may.Off) End(i, how, "It is not allowed any more.");
                continue;
            }
            // Kept to fewer folders than it was started with.
            if (grant.Level == Level.Folders && i.Live && (i.IsTerminal || i.Job.IsCommand) && !(i.Confined is { } c && c.All(f => _folders.Inside(f, grant.Folders)))) End(i, Stage.Stopped, "It may use other folders now.");
        }
    }

    // As it starts it is written down whole.
    private void Note(Item i, string what, string? about = null, J? more = null) { if (!i.Own) _log.Note(i.Id, i.Silicon, what, about ?? (what == "started" ? i.Job.Whole : i.Job.What), J.Obj(("kind", i.Job.Kind), ("cwd", i.Cwd.OrNull()), ("reason", i.Job.Why.OrNull())).Merge(more ?? J.Obj()), i.Of); }

    private static async Task Quietly(Task t) { try { await t; } catch (ApiError) { } }
}

/// <summary>A key's name as the server writes it, as a terminal hears it.</summary>
public static class Keys
{
    public static string Bytes(string key) => key switch
    {
        "enter" => "\r", "tab" => "\t", "shift-tab" => "\x1b[Z", "esc" => "\x1b", "backspace" => "\x7f", "delete" => "\x1b[3~", "insert" => "\x1b[2~", "space" => " ",
        "up" => "\x1b[A", "down" => "\x1b[B", "right" => "\x1b[C", "left" => "\x1b[D", "home" => "\x1b[H", "end" => "\x1b[F", "page-up" => "\x1b[5~", "page-down" => "\x1b[6~",
        "f1" => "\x1bOP", "f2" => "\x1bOQ", "f3" => "\x1bOR", "f4" => "\x1bOS", "f5" => "\x1b[15~", "f6" => "\x1b[17~", "f7" => "\x1b[18~", "f8" => "\x1b[19~", "f9" => "\x1b[20~", "f10" => "\x1b[21~", "f11" => "\x1b[23~", "f12" => "\x1b[24~",
        "ctrl-space" => "\0",
        _ when key.StartsWith("ctrl-", StringComparison.Ordinal) && key.Length == 6 => ((char)(char.ToUpperInvariant(key[5]) & 0x1f)).ToString(),
        _ when key.StartsWith("alt-", StringComparison.Ordinal) && key.Length == 5 => "\x1b" + key[4],
        _ => "",
    };
}
