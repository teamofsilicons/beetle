using System.Diagnostics;
using System.Text;
using Beetle.Core;
using Beetle.Core.Computer;

namespace Beetle.Core.Tests;

/// <summary>A stand-in for this PC: real programs of the machine the tests run on, started plainly.</summary>
public sealed class TestPc : IPc
{
    public List<Launch> Started { get; } = [];
    public List<Job> Done { get; } = [];
    public Func<Job, (J?, byte[]?)>? Doing;
    public string? InShell;                         // what runs in the terminal, as a test says
    public string? Lead;                            // what an app's name leads to
    public string? On;                              // what a number of ui.tree's stands for now
    public string? Meant(Job job) => On;
    public string? Keeps;                           // what Windows itself keeps Beetle out of, as a silicon hears it
    public string? Kept(Job job, string path) => Keeps;
    public Task<string?> Leads(Job job, CancellationToken ct) => Task.FromResult(Lead);

    public string? ShellPath(string name) => name == "wsl" ? null : OperatingSystem.IsWindows() ? "cmd.exe" : "/bin/sh";

    public Task<(J? Result, byte[]? File)> Do(Job job, CancellationToken ct) { Done.Add(job); return Task.FromResult(Doing?.Invoke(job) ?? (J.Obj(("ok", true)), null)); }

    public IRunning Start(Launch l, Action<string> output, Action<int> ended)
    {
        Started.Add(l);
        var win = OperatingSystem.IsWindows();
        var info = new ProcessStartInfo(l.Shell) { RedirectStandardOutput = true, RedirectStandardInput = true, RedirectStandardError = true, UseShellExecute = false, WorkingDirectory = l.Cwd };
        if (l.Command is not null) { info.ArgumentList.Add(win ? "/c" : "-c"); info.ArgumentList.Add(win ? l.Command : l.Command + " 2>&1"); }
        info.Environment.Clear();
        foreach (var (k, v) in l.Environment) info.Environment[k] = v;
        var p = Process.Start(info)!;
        if (l.Stdin is not null) p.StandardInput.Write(l.Stdin);
        if (!l.Terminal) p.StandardInput.Close();
        var text = new TextIn();
        var reading = Task.Run(async () =>
        {
            var b = new byte[16 << 10];
            int n;
            while ((n = await p.StandardOutput.BaseStream.ReadAsync(b)) > 0) output(text.Take(b.AsSpan(0, n)));
        });
        _ = Task.Run(async () => { await p.WaitForExitAsync(); await Task.WhenAny(reading, Task.Delay(5000)); ended(p.ExitCode); });
        return new Running(this, p, l.Terminal);
    }

    private sealed class Running(TestPc pc, Process p, bool terminal) : IRunning
    {
        public void Write(string text) { if (terminal) { p.StandardInput.Write(text.Replace('\r', '\n')); p.StandardInput.Flush(); } }
        public void Resize(int cols, int rows) { }
        public void Kill() { if (!p.HasExited) p.Kill(true); }
        public string? Program() => pc.InShell;
    }
}

/// <summary>The job half of a Beetle, as server/computer.js keeps it.</summary>
public sealed class JobServer
{
    public sealed class Item_ { public string State = "queued"; public List<byte> Got = []; public long Gap; public J Last = J.Obj(); public List<J> Said = []; public bool Go = true; public int Typed; }
    public Dictionary<string, Item_> Items { get; } = [];
    public FakeBeetle Beetle { get; } = new();
    public int Drop;                                 // so many answers are lost on their way back

    public JobServer()
    {
        Beetle.On("POST", "/api/phone/devices/pc-12345678/jobs/*", Answer).On("POST", "/api/phone/devices/pc-12345678/terminals/*", Answer);
    }

    public Item_ this[string id] { get { lock (Items) { if (!Items.TryGetValue(id, out var i)) Items[id] = i = new(); return i; } } }

    private object Answer(FakeBeetle.Asked a)
    {
        var i = this[a.Path[(a.Path.LastIndexOf('/') + 1)..]];
        lock (i)
        {
            i.Said.Add(a.Body);
            i.Last = i.Last.Merge(a.Body);
            if (a.Body.So("output") is { Length: > 0 } o)
            {
                var b = Encoding.UTF8.GetBytes(o);
                var at = a.Body.Lo("seq")!.Value;
                var end = i.Got.Count + i.Gap;
                if (at > end && a.Body.B("gap")) { i.Gap += at - end; end = at; }
                if (at <= end && at + b.Length > end) i.Got.AddRange(b.Skip((int)(end - at)));
            }
            if (a.Body.Io("input") is { } n) i.Typed = n;
            if (a.Body.So("state") is { } s && i.State is not ("done" or "failed" or "refused" or "stopped" or "closed")) i.State = s;
            if (Drop > 0) { Drop--; return FakeBeetle.Wrong(502, "bad_gateway", "Lost."); }
            return J.Obj(("go", i.Go && i.State is not ("done" or "failed" or "refused" or "stopped" or "closed")), ("state", i.State), ("have", i.Got.Count + i.Gap), ("input", i.Typed));
        }
    }

    public string Output(string id) { var i = this[id]; lock (i) return Encoding.UTF8.GetString(i.Got.ToArray()); }
    public string State(string id) { var i = this[id]; lock (i) return i.State; }
}

public class RunnerTests
{
    private static readonly Who Scout = new("si:scout", "Scout", null, "silicon", "u-1");
    private static readonly bool Win = OperatingSystem.IsWindows();

    private sealed record Bench(Runner R, Permissions May, JobServer S, TestPc Pc, Temp T, JobLog Log);

    private static void With(Func<Bench, Task> what, int seconds = 40)
    {
        using var t = new Temp();
        Directory.CreateDirectory(t["work"]);
        var s = new JobServer();
        var hub = Make.Hub(t, s.Beetle);
        using var may = new Permissions(hub.Places, new PlainSeal());
        var folders = new Folders(t.Dir, [t["beetle"]]);
        var pc = new TestPc();
        var log = new JobLog(hub.Places);
        Pump.Run(async () =>
        {
            var r = new Runner(hub.Api, may, new Gate(may, folders, () => false), folders, log, pc, "pc-12345678") { Look = TimeSpan.FromMilliseconds(40), Settle = TimeSpan.FromMilliseconds(120), Retry = TimeSpan.FromMilliseconds(60) };
            try { await what(new(r, may, s, pc, t, log)); } finally { r.CloseAll(); }
        }, seconds);
    }

    private static J Ev(string id, string kind, J args, int? timeout = null, string? needs = null) =>
        J.Obj(("type", "job"), ("id", id), ("kind", kind), ("args", args), ("timeout", timeout), ("needs", needs), ("why", "to try"), ("silicon", Scout.Json), ("have", 0));
    private static J Cmd(string id, string unix, string win, int? timeout = null) => Ev(id, "run", J.Obj(("command", Win ? win : unix)), timeout);
    private static void Allow(Bench b, string part, Level level = Level.Always) => b.May.Allow(Scout, part, new Grant(level, []));

    [Fact]
    public void What_is_denied_never_starts() => With(async b =>
    {
        b.May.Deny(Scout, Parts.Terminal);
        b.R.On(Cmd("j1", "touch made", "echo x>made"));
        await Until.True(() => b.S.State("j1") == "refused");
        Assert.Contains("Only they can change that", b.S["j1"].Last.S("error"));
        Assert.Empty(b.Pc.Started);
        Assert.Contains(b.Log.Read(), l => l.S("id") == "j1" && l.S("what") == "refused");
    });

    [Fact]
    public void Before_anything_is_chosen_it_asks_and_a_yes_is_for_that_one() => With(async b =>
    {
        foreach (var id in new[] { "one", "two" }) b.R.On(Cmd(id, "echo ok", "echo ok"));
        await Until.True(() => b.S.State("one") == "asking" && b.S.State("two") == "asking");
        Assert.Empty(b.Pc.Started);
        b.R.Answer(b.R.Find("one")!, true);
        await Until.True(() => b.S.State("one") == "done");
        Assert.Equal("asking", b.S.State("two"));
        // Another part's choice is not about these.
        Allow(b, Parts.Files);
        Assert.False(b.R.Find("two")!.Over);
        b.May.Deny(Scout, Parts.Terminal);
        await Until.True(() => b.S.State("two") == "refused");
        Assert.Contains("Only they can change that", b.S["two"].Last.S("error"));
        Assert.Single(b.Pc.Started);
    });

    [Fact]
    public void Three_things_of_one_silicon_wait_and_no_more() => With(async b =>
    {
        foreach (var id in new[] { "a", "b", "c", "d" }) b.R.On(Cmd(id, "echo ok", "echo ok"));
        b.R.On(Cmd("other", "echo ok", "echo ok").With("silicon", new Who("si:pip", "Pip", Uuid: "u-2").Json));
        await Until.True(() => b.S.State("d") == "refused" && b.S.State("other") == "asking");
        Assert.Equal("They have not answered yet.", b.S["d"].Last.S("error"));
        b.R.Answer(b.R.Find("a")!, false);
        b.R.On(Cmd("e", "echo ok", "echo ok"));
        await Until.True(() => b.S.State("e") == "asking");
    });

    [Fact]
    public void A_folder_that_Windows_protects_is_told_from_one_that_is_not_there() => With(async b =>
    {
        Allow(b, Parts.Files);
        J Read(string id) => Ev(id, "file.read", J.Obj(("path", "~/work/none.txt")));
        b.R.On(Read("gone"));
        await Until.True(() => b.S.State("gone") == "failed");
        Assert.DoesNotContain("Windows protects", b.S["gone"].Last.S("error"));
        b.Pc.Keeps = "Windows protects work on this PC.";
        b.R.On(Read("kept"));
        await Until.True(() => b.S.State("kept") == "failed");
        Assert.Equal(b.Pc.Keeps, b.S["kept"].Last.S("error"));
    });

    [Fact]
    public void A_command_says_it_starts_before_it_does_and_everything_it_printed() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        b.R.On(Cmd("j1", "echo héllo; echo wrong >&2; exit 3", "echo hello& exit 3"));
        await Until.True(() => b.S.State("j1") == "failed");
        Assert.Equal("running", b.S["j1"].Said[0].S("state"));
        Assert.False(b.S["j1"].Said[0].Has("output"));
        Assert.StartsWith(Win ? "hello" : "héllo", b.S.Output("j1"));
        Assert.Equal(3, b.S["j1"].Last.Io("exit"));
        Assert.Equal(["asked", "started", "failed"], new[] { "asked" }.Concat(b.Log.Read().Where(l => l.S("id") == "j1").Reverse().Select(l => l.S("what"))));
        Assert.Contains(Win ? "hello" : "héllo", b.Log.Printed("j1"));
    });

    [Fact]
    public void Nothing_starts_when_Beetle_does_not_say_go() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        b.S["j1"].Go = false;
        b.R.On(Cmd("j1", "echo x", "echo x"));
        await Until.True(() => b.R.Find("j1")?.Over == true);
        Assert.Empty(b.Pc.Started);
    });

    [Fact]
    public void One_that_asks_waits_for_a_tap_here() => With(async b =>
    {
        Allow(b, Parts.Terminal, Level.Ask);
        var asked = new List<Item>();
        b.R.Asked += asked.Add;
        b.R.On(Cmd("yes", "echo ok", "echo ok"));
        b.R.On(Cmd("no", "echo ok", "echo ok"));
        b.R.On(Cmd("phone", "echo ok", "echo ok"));
        await Until.True(() => b.S.State("yes") == "asking" && b.S.State("no") == "asking" && b.S.State("phone") == "asking");
        await Task.Delay(150);
        Assert.Empty(b.Pc.Started);
        Assert.Equal(3, asked.Count);
        // Said to have been tapped on a phone, which they did not turn on here.
        b.R.On(J.Obj(("type", "allowed"), ("id", "phone")));
        await Task.Delay(150);
        Assert.Empty(b.Pc.Started);
        b.R.Answer(asked[0], true);
        b.R.Answer(asked[1], false);
        await Until.True(() => b.S.State("yes") == "done" && b.S.State("no") == "refused");
        Assert.Single(b.Pc.Started);
        b.May.PhoneAsks = true;
        b.R.On(J.Obj(("type", "allowed"), ("id", "phone")));
        await Until.True(() => b.S.State("phone") == "done");
    });

    /// <summary>The line to Beetle was down as they tapped on their phone: it says so with the job, once it is back.</summary>
    [Fact]
    public void A_yes_from_the_phone_that_came_while_the_line_was_down_counts_where_that_is_on() => With(async b =>
    {
        Allow(b, Parts.Terminal, Level.Ask);
        J With_(string id, string by) => Cmd(id, "echo ok", "echo ok").With("approved", by);
        b.R.On(With_("off", "phone"));
        b.R.On(With_("word", "computer"));
        await Until.True(() => b.S.State("off") == "asking" && b.S.State("word") == "asking");
        await Task.Delay(150);
        Assert.Empty(b.Pc.Started);
        b.May.PhoneAsks = true;
        // It is handed over once more while it still asks here.
        b.R.On(With_("off", "phone"));
        await Until.True(() => b.S.State("off") == "done");
        var asked = 0;
        b.R.Asked += _ => asked++;
        b.R.On(With_("on", "phone"));
        await Until.True(() => b.S.State("on") == "done");
        Assert.Equal((0, 2), (asked, b.Pc.Started.Count));
        Assert.Contains(b.Log.Read(), l => l.S("id") == "on" && l.S("what") == "allowed on their phone");
        // Not for what the phone could not show them: which program that name leads to here.
        Allow(b, Parts.Control);
        b.Pc.Lead = @"C:\x\notes.exe";
        b.R.On(Ev("app", "open", J.Obj(("app", "Notes"))).With("approved", "phone"));
        await Until.True(() => b.S.State("app") == "asking");
        b.R.On(J.Obj(("type", "allowed"), ("id", "app")));
        await Task.Delay(150);
        Assert.Empty(b.Pc.Done);
        b.R.Answer(b.R.Find("app")!, true);
        await Until.True(() => b.S.State("app") == "done");
        Assert.Equal(@"C:\x\notes.exe", Assert.Single(b.Pc.Done).Really);
    });

    /// <summary>Nor for a file whose path leads somewhere else: only this PC says where.</summary>
    [Fact]
    public void A_yes_from_the_phone_is_not_for_a_file_that_is_really_elsewhere() => With(async b =>
    {
        Allow(b, Parts.Files, Level.Ask);
        b.May.PhoneAsks = true;
        Directory.CreateDirectory(b.T["keys"]);
        File.WriteAllText(b.T["keys/id"], "a key");
        File.WriteAllText(b.T["work/plain.txt"], "plain");
        Directory.CreateSymbolicLink(b.T["work/way"], b.T["keys"]);
        b.R.On(Ev("plain", "file.read", J.Obj(("path", "~/work/plain.txt"))));
        b.R.On(Ev("way", "file.read", J.Obj(("path", "~/work/way/id"))));
        b.R.On(Ev("late", "file.read", J.Obj(("path", "~/work/way/id"))).With("approved", "phone"));
        await Until.True(() => new[] { "plain", "way", "late" }.All(x => b.S.State(x) == "asking"));
        foreach (var id in new[] { "plain", "way", "late" }) b.R.On(J.Obj(("type", "allowed"), ("id", id)));
        await Until.True(() => b.S.State("plain") == "done");
        await Task.Delay(150);
        Assert.Equal(("asking", "asking"), (b.S.State("way"), b.S.State("late")));
        Assert.EndsWith(Path.Combine("keys", "id"), b.R.Find("way")!.Leads);
        b.R.Answer(b.R.Find("way")!, true);
        await Until.True(() => b.S.State("way") == "done");
    });

    /// <summary>A press is asked for by a number. What it stands for is shown, and the yes is for that and nothing else.</summary>
    [Fact]
    public void A_yes_to_a_press_is_for_what_was_shown() => With(async b =>
    {
        Allow(b, Parts.Control, Level.Ask);
        b.May.PhoneAsks = true;
        J Press(string id) => Ev(id, "ui.act", J.Obj(("app", "Shop"), ("target", "12")));
        b.Pc.On = "button “Cancel”";
        foreach (var id in new[] { "same", "other", "alike" }) b.R.On(Press(id));
        await Until.True(() => new[] { "same", "other", "alike" }.All(x => b.S.State(x) == "asking"));
        Assert.Contains("button “Cancel”", b.R.Find("same")!.Job.Whole);
        // The phone has only the number.
        b.R.On(J.Obj(("type", "allowed"), ("id", "same")));
        await Task.Delay(150);
        Assert.Empty(b.Pc.Done);
        b.R.Answer(b.R.Find("same")!, true);
        await Until.True(() => b.S.State("same") == "done");
        // Looked at again meanwhile: another thing, and one of the same words (each look makes its own).
        b.Pc.On = "button “Pay”";
        b.R.Answer(b.R.Find("other")!, true);
        b.Pc.On = new string("button “Cancel”".AsSpan());
        b.R.Answer(b.R.Find("alike")!, true);
        await Until.True(() => b.S.State("other") == "refused" && b.S.State("alike") == "refused");
        Assert.Contains("Ask once more", b.S["other"].Last.S("error"));
        Assert.Single(b.Pc.Done);
    });

    /// <summary>Beetle was out of reach as they said yes, for longer than anybody would try.</summary>
    [Fact]
    public void A_yes_is_kept_until_Beetle_hears_it() => With(async b =>
    {
        Allow(b, Parts.Terminal, Level.Ask);
        foreach (var id in new[] { "kept", "ended", "taken" }) b.R.On(Cmd(id, "echo ok", "echo ok"));
        await Until.True(() => new[] { "kept", "ended", "taken" }.All(x => b.S.State(x) == "asking"));
        b.S.Beetle.Offline = true;
        foreach (var id in new[] { "kept", "ended", "taken" }) b.R.Answer(b.R.Find(id)!, true);
        // More than forty tries.
        await Task.Delay(3500);
        Assert.All(new[] { "kept", "ended", "taken" }, id => Assert.False(b.R.Find(id)!.Over));
        b.R.StopIt(b.R.Find("taken")!);
        // Nobody waits for this one any more.
        b.S["ended"].Go = false;
        b.S.Beetle.Offline = false;
        await Until.True(() => b.S.State("kept") == "done" && b.R.Find("ended")!.Over);
        await Task.Delay(150);
        Assert.Single(b.Pc.Started);
    });

    /// <summary>The line broke before Beetle heard anything of it from here: to Beetle it is still to come, and not among what goes on.</summary>
    [Fact]
    public void What_Beetle_never_heard_about_is_not_taken_for_stopped() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        Allow(b, Parts.Files, Level.Ask);
        File.WriteAllText(b.T["work/a.txt"], "a");
        b.S.Beetle.Offline = true;
        J run = Cmd("run", "echo ok", "echo ok"), read = Ev("read", "file.read", J.Obj(("path", "~/work/a.txt")));
        b.R.On(run);
        b.R.On(read);
        await Task.Delay(100);
        b.R.On(J.Obj(("type", "resume"), ("jobs", J.Arr()), ("terminals", J.Arr())));
        Assert.Equal((false, Stage.Asking), (b.R.Find("run")!.Over, b.R.Find("read")!.Stage));
        b.S.Beetle.Offline = false;
        b.R.On(run);
        b.R.On(read);
        await Until.True(() => b.S.State("run") == "done" && b.S.State("read") == "asking");
        b.R.Answer(b.R.Find("read")!, true);
        await Until.True(() => b.S.State("read") == "done");
        Assert.Single(b.Pc.Started);
    });

    /// <summary>Beetle takes its time to say go, and meanwhile they choose otherwise.</summary>
    [Fact]
    public void What_was_chosen_while_it_waited_for_Beetle_counts() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        Allow(b, Parts.Automation);
        foreach (var (id, change) in new (string, Action)[]
        {
            ("asks", () => Allow(b, Parts.Terminal, Level.Ask)),
            ("folder", () => b.May.Allow(Scout, Parts.Terminal, new Grant(Level.Folders, [b.T["work"]]))),
            ("taken", () => b.May.Take(Scout, Parts.Terminal)),
            ("off", () => b.May.Off = true),
            ("stopped", () => b.R.StopAll()),
        })
        {
            b.May.Off = false;
            Allow(b, Parts.Terminal);
            var before = b.Pc.Started.Count;
            var go = new TaskCompletionSource();
            var there = 0;
            b.S.Beetle.On("POST", "/api/phone/devices/pc-12345678/jobs/" + id, _ => { there++; return Late(); });
            async Task<J> Late() { await go.Task; return J.Obj(("go", true), ("state", "running"), ("have", 0), ("input", 0)); }
            b.R.On(Cmd(id, "echo x", "echo x"));
            await Until.True(() => there == 1, id);
            change();
            go.SetResult();
            if (id == "folder")
            {
                // Allowed still, and no further than the folder.
                await Until.True(() => b.R.Find(id)!.Over, id);
                Assert.Equal([b.T["work"]], b.Pc.Started.Last().Confine!);
                continue;
            }
            await Until.True(() => b.R.Find(id)!.Over, id);
            await Task.Delay(100);
            Assert.True(b.Pc.Started.Count == before, $"{id} was started all the same");
        }
    });

    [Fact]
    public void Nothing_is_left_of_what_was_done_for_the_one_before() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        b.R.On(Cmd("j1", "echo secret", "echo secret"));
        b.R.On(Cmd("long", "sleep 60", "ping -n 60 127.0.0.1 >nul"));
        var own = b.R.OpenOwn("powershell");
        await Until.True(() => b.S.State("j1") == "done" && b.S.State("long") == "running");
        b.R.Forget();
        Assert.Empty(b.R.Items);
        await Until.True(() => own.Over);
    });

    [Fact]
    public void Taking_the_permission_back_ends_what_runs_and_what_waits() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        b.R.On(Cmd("long", "sleep 60", "ping -n 60 127.0.0.1 >nul"));
        await Until.True(() => b.S.State("long") == "running" && b.Pc.Started.Count == 1);
        b.May.Take(Scout, Parts.Terminal);
        await Until.True(() => b.S.State("long") == "stopped", seconds: 5);
        Allow(b, Parts.Terminal, Level.Ask);
        b.R.On(Cmd("waits", "echo x", "echo x"));
        await Until.True(() => b.S.State("waits") == "asking");
        b.May.Off = true;
        await Until.True(() => b.S.State("waits") == "refused");
        Assert.Single(b.Pc.Started);
    });

    [Fact]
    public void Stop_everything_ends_all_of_it_with_all_it_started() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        var mark = b.T["work/alive"];
        b.R.On(Cmd("a", $"(while true; do date > '{mark}'; sleep 0.05; done) & wait", "ping -n 60 127.0.0.1 >nul"));
        b.R.On(Cmd("b", "sleep 60", "ping -n 60 127.0.0.1 >nul"));
        await Until.True(() => b.Pc.Started.Count == 2 && (Win || File.Exists(mark)));
        b.R.StopAll();
        await Until.True(() => b.S.State("a") == "stopped" && b.S.State("b") == "stopped");
        if (Win) return;
        await Task.Delay(200);
        File.Delete(mark);
        await Task.Delay(300);
        Assert.False(File.Exists(mark), "What it started is still running.");
    });

    [Fact]
    public void Cancelled_from_afar_ends_here() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        b.R.On(Cmd("j", "sleep 60", "ping -n 60 127.0.0.1 >nul"));
        await Until.True(() => b.Pc.Started.Count == 1);
        b.R.On(J.Obj(("type", "cancel"), ("id", "j"), ("why", "stopped")));
        await Until.True(() => b.S.State("j") == "stopped", seconds: 5);
        Assert.Empty(b.R.Running);
    });

    [Fact]
    public void One_that_takes_too_long_is_ended() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        var at = Stopwatch.StartNew();
        b.R.On(Cmd("j", "echo first; sleep 60", "echo first& ping -n 60 127.0.0.1 >nul", 1));
        await Until.True(() => b.S.State("j") == "failed", seconds: 8);
        Assert.InRange(at.Elapsed.TotalSeconds, 0.8, 8);
        Assert.Contains("longer than 1 second", b.S["j"].Last.S("error"));
        Assert.StartsWith("first", b.S.Output("j"));
    });

    [Fact]
    public void Very_long_output_keeps_its_end_and_says_what_is_missing() => With(async b =>
    {
        if (Win) return;
        Allow(b, Parts.Terminal);
        // Beetle hears nothing while it prints ten megabytes.
        b.S.Beetle.On("POST", "/api/phone/devices/pc-12345678/jobs/*", a => a.Body.Has("output") && b.R.Find("j")!.Live ? FakeBeetle.Wrong(503, "busy", "Later.") : null!);
        b.S.Beetle.On("POST", "/api/phone/devices/pc-12345678/jobs/j", a => b.R.Find("j") is { Live: true } && a.Body.Has("output") ? FakeBeetle.Wrong(503, "busy", "Later.") : AnswerOf(b, a));
        b.R.On(Cmd("j", "yes 0123456789abcdef0123456789abcdef | head -c 10000000; echo; echo the end", ""));
        await Until.True(() => b.S.State("j") == "done", seconds: 30);
        var got = b.S["j"];
        Assert.EndsWith("the end\n", b.S.Output("j"));
        Assert.True(got.Gap > 7_000_000);
        Assert.Equal(10_000_009, got.Gap + got.Got.Count);
        Assert.InRange(got.Got.Count, 2 << 20, (2 << 20) + (64 << 10));
    }, 60);

    private static object AnswerOf(Bench b, FakeBeetle.Asked a) => typeof(JobServer).GetMethod("Answer", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)!.Invoke(b.S, [a])!;

    [Fact]
    public void A_command_goes_on_while_the_line_is_away_and_says_the_rest_after() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        b.R.On(Cmd("j", "echo one; sleep 0.6; echo two", "echo one& ping -n 2 127.0.0.1 >nul& echo two"));
        await Until.True(() => b.S.Output("j").Contains("one"));
        b.S.Beetle.Offline = true;
        await Until.True(() => b.R.Find("j")!.Over);
        Assert.DoesNotContain("two", b.S.Output("j"));
        b.S.Beetle.Offline = false;
        await Until.True(() => b.S.State("j") == "done");
        Assert.Equal(Win ? "one\r\ntwo\r\n" : "one\ntwo\n", b.S.Output("j"));
    });

    [Fact]
    public void An_answer_lost_on_the_way_says_nothing_twice() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        b.R.On(Cmd("j", "for i in 1 2 3 4 5; do echo $i; sleep 0.05; done", "for %i in (1 2 3 4 5) do @echo %i"));
        await Until.True(() => b.Pc.Started.Count == 1);
        b.S.Drop = 3;
        await Until.True(() => b.S.State("j") == "done");
        await Until.True(() => b.R.Items.All(i => i.Over));
        Assert.Equal("12345", string.Concat(b.S.Output("j").Where(char.IsDigit)));
    });

    [Fact]
    public void After_a_new_line_what_was_stopped_meanwhile_ends_and_what_is_unknown_is_said() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        b.R.On(Cmd("kept", "sleep 60", "ping -n 60 127.0.0.1 >nul"));
        b.R.On(Cmd("gone", "sleep 60", "ping -n 60 127.0.0.1 >nul"));
        await Until.True(() => b.Pc.Started.Count == 2);
        b.R.On(J.Obj(("type", "resume"), ("jobs", J.Arr(J.Obj(("id", "kept"), ("have", 0), ("state", "running")), J.Obj(("id", "before"), ("have", 9), ("state", "running")))), ("terminals", J.Arr(J.Obj(("id", "term"), ("have", 0), ("input", 0), ("state", "open"))))));
        await Until.True(() => b.R.Find("gone")!.Over && b.S.State("before") == "stopped" && b.S.State("term") == "closed");
        Assert.True(b.R.Find("kept")!.Live);
    });

    private static J Open(string id, string? needs = null) => J.Obj(("type", "terminal.open"), ("id", id), ("name", "dev"), ("cwd", "~"), ("cols", 100), ("rows", 30), ("silicon", Scout.Json), ("needs", needs), ("have", 0));
    private static J Input(string id, int n, string text, params string[] keys) => J.Obj(("type", "terminal.input"), ("id", id), ("n", n), ("text", text), ("keys", J.Texts(keys)));

    [Fact]
    public void A_terminal_takes_what_is_typed_in_order_and_once() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        b.R.On(Open("t"));
        await Until.True(() => b.S.State("t") == "open");
        b.R.On(Input("t", 1, "echo a1b", "enter"));
        b.R.On(Input("t", 1, "echo a1b", "enter"));
        b.R.On(Input("t", 2, "echo c2d", "enter"));
        await Until.True(() => b.S.Output("t").Contains("c2d") && b.S["t"].Typed == 2);
        if (!Win) Assert.Equal("a1b\nc2d\n", b.S.Output("t"));
        await Until.True(() => b.S["t"].Last["busy"].Flag == false);
        b.R.On(J.Obj(("type", "terminal.close"), ("id", "t"), ("why", "stopped")));
        await Until.True(() => b.S.State("t") == "closed");
    });

    [Fact]
    public void A_terminal_the_person_holds_or_that_asks_for_a_password_takes_nothing_from_a_silicon() => With(async b =>
    {
        if (Win) return;
        Allow(b, Parts.Terminal);
        b.R.On(Open("t"));
        await Until.True(() => b.S.State("t") == "open");
        var t = b.R.Find("t")!;
        b.R.Hold(t, true);
        await Until.True(() => b.S["t"].Last["held"].Flag == true);
        b.R.On(Input("t", 1, "echo later", "enter"));
        await Task.Delay(200);
        Assert.Equal((0, ""), (b.S["t"].Typed, b.S.Output("t")));
        b.R.Hold(t, false);
        await Until.True(() => b.S.Output("t").Contains("later"));
        b.Pc.InShell = "ssh";
        b.R.On(Input("t", 2, "printf 'Password: '; read x; echo got-$x", "enter"));
        await Until.True(() => b.S["t"].Last["secret"].Flag == true);
        // What comes in that moment is answered, and typed neither then nor after.
        b.R.On(Input("t", 3, "hunter2", "enter"));
        await Until.True(() => b.S["t"].Typed == 3);
        Assert.True(b.S["t"].Last["secret"].Flag);
        Assert.DoesNotContain("hunter2", b.S.Output("t"));
        // The person types it themself, and the terminal is theirs until they hand it back.
        b.R.Type(t, "mine\r");
        await Until.True(() => b.S.Output("t").Contains("got-mine"));
        Assert.True(t.Held);
        Assert.DoesNotContain(b.Log.Read(), l => l.S("about").Contains("mine"));
        b.Pc.InShell = null;
        b.R.Hold(t, false);
        b.R.On(Input("t", 4, "echo after", "enter"));
        await Until.True(() => b.S.Output("t").Contains("after"));
        Assert.DoesNotContain("hunter2", b.S.Output("t"));
    });

    [Fact]
    public void A_shell_that_asks_for_a_password_itself_is_held_as_well() => With(async b =>
    {
        if (Win) return;
        Allow(b, Parts.Terminal);
        b.R.On(Open("t"));
        // No program runs: PowerShell's own Read-Host, or `read -s`.
        b.R.On(Input("t", 1, "printf 'Password: '; read x; echo got-$x", "enter"));
        await Until.True(() => b.S["t"].Last["secret"].Flag == true && b.S["t"].Last["waiting"].Flag == true);
        b.R.On(Input("t", 2, "", "ctrl-c"));
        await Until.True(() => b.S["t"].Typed == 2);
    });

    [Fact]
    public void After_each_thing_typed_it_says_again_whether_it_is_busy() => With(async b =>
    {
        if (Win) return;
        Allow(b, Parts.Terminal);
        b.R.On(Open("t"));
        await Until.True(() => b.S.State("t") == "open");
        // A shell that shows a prompt, as those of Windows do.
        const string ps = "printf 'PS C:\\\\code> '";
        for (var n = 1; n < 4; n++)
        {
            var said = b.S["t"].Said.Count;
            var at = DateTimeOffset.Now;
            b.R.On(Input("t", n, $"echo; echo out{n}; {ps}", "enter"));
            await Until.True(() => b.S["t"].Said.Skip(said).Any(s => s["busy"].Flag == false));
            // At once, as the prompt says so: not after the long wait for a shell that shows nothing known.
            Assert.True(DateTimeOffset.Now - at < TimeSpan.FromMilliseconds(850), (DateTimeOffset.Now - at).ToString());
            Assert.Equal(n, b.S["t"].Typed);
        }
        // Now that its prompt is known, a shell without one is at work, though no program runs in it.
        var before = b.S["t"].Said.Count;
        b.R.On(Input("t", 4, $"echo; sleep 1.5; {ps}", "enter"));
        await Until.True(() => b.S["t"].Said.Skip(before).Any(s => s["busy"].Flag == true));
        Assert.DoesNotContain(b.S["t"].Said.Skip(before), s => s["busy"].Flag == false);
        await Until.True(() => b.S["t"].Said.Skip(before).Any(s => s["busy"].Flag == false));
    });

    [Fact]
    public void Nothing_that_would_be_administrator_is_typed() => With(async b =>
    {
        Allow(b, Parts.Terminal);
        b.R.On(Open("t"));
        await Until.True(() => b.S.State("t") == "open");
        b.R.On(Input("t", 1, "sudo echo x7x", "enter"));
        await Until.True(() => b.S.Output("t").Contains("Nothing runs as administrator"));
        await Task.Delay(150);
        Assert.DoesNotContain("x7x", b.S.Output("t"));
    });

    [Fact]
    public void A_terminal_of_ones_own_is_nobody_elses_until_it_is_handed_over() => With(async b =>
    {
        b.S.Beetle.On("POST", "/api/phone/devices/pc-12345678/terminals", J.Obj(("id", "t_new"), ("go", true), ("have", 0)));
        var own = b.R.OpenOwn();
        b.R.Type(own, Win ? "echo hi\r\n" : "echo hi\r");
        await Until.True(() => own.Output.All().Contains("hi"));
        Assert.Empty(b.S.Beetle.Heard);
        await Assert.ThrowsAsync<PcException>(() => b.R.HandOver(own, Scout));
        Allow(b, Parts.Terminal);
        await b.R.HandOver(own, Scout);
        await Until.True(() => b.S.Output("t_new").Contains("hi"));
        b.R.On(Input("t_new", 1, "echo two", "enter"));
        await Until.True(() => b.S.Output("t_new").Contains("two"));
    });

    [Fact]
    public void Files_are_listed_read_and_written_where_allowed() => With(async b =>
    {
        b.May.Allow(Scout, Parts.Files, new Grant(Level.Folders, [b.T["work"]]));
        b.R.On(Ev("w", "file.write", J.Obj(("path", b.T["work/sub/a.txt"]), ("text", "héllo"))));
        await Until.True(() => b.S.State("w") == "done");
        b.R.On(Ev("a", "file.write", J.Obj(("path", b.T["work/sub/a.txt"]), ("text", "!"), ("append", true))));
        await Until.True(() => b.S.State("a") == "done");
        Assert.Equal("héllo!", File.ReadAllText(b.T["work/sub/a.txt"]));
        b.R.On(Ev("r", "file.read", J.Obj(("path", b.T["work/sub/a.txt"]), ("from", 0), ("length", 2))));
        await Until.True(() => b.S.State("r") == "done");
        Assert.Equal(("h", 1), (b.S["r"].Last["result"].S("text"), b.S["r"].Last["result"].I("next")));
        b.R.On(Ev("l", "file.list", J.Obj(("path", b.T["work"]))));
        await Until.True(() => b.S.State("l") == "done");
        Assert.Equal(("sub", "folder"), (b.S["l"].Last["result"]["items"].Items[0].S("name"), b.S["l"].Last["result"]["items"].Items[0].S("kind")));
        // A shorter one leaves nothing of the longer behind it.
        b.R.On(Ev("s", "file.write", J.Obj(("path", b.T["work/sub/a.txt"]), ("text", "ho"))));
        await Until.True(() => b.S.State("s") == "done");
        Assert.Equal("ho", File.ReadAllText(b.T["work/sub/a.txt"]));
        Assert.Contains(b.Log.Read(), l => l.S("id") == "s" && l.S("what") == "started" && l.S("about").EndsWith("\n\nho", StringComparison.Ordinal));
        b.R.On(Ev("x", "file.write", J.Obj(("path", b.T["beetle/Private/permissions"]), ("text", "{}"))));
        await Until.True(() => b.S.State("x") == "refused");
        b.R.On(Ev("n", "file.read", J.Obj(("path", b.T["work/none.txt"]))));
        await Until.True(() => b.S.State("n") == "failed");
    });

    [Fact]
    public void Files_go_and_come_whole_in_parts() => With(async b =>
    {
        Allow(b, Parts.Files);
        var big = new byte[9 << 20];
        new Random(1).NextBytes(big);
        var up = new MemoryStream();
        var cut = 1;
        b.S.Beetle.On("PUT", "/api/phone/devices/pc-12345678/files/f_up*", a =>
        {
            Assert.EndsWith($"at={up.Length}&total={big.Length}", a.Path);
            if (up.Length > 0 && cut-- > 0) return FakeBeetle.Wrong(502, "bad_gateway", "Lost.");
            up.Write(a.Raw);
            return J.Obj(("have", up.Length));
        });
        b.S.Beetle.On("GET", "/api/phone/devices/pc-12345678/files/f_down*", a => big);
        File.WriteAllBytes(b.T["work/big.bin"], big);
        b.R.On(Ev("up", "file.pull", J.Obj(("path", b.T["work/big.bin"]), ("file", "f_up"))));
        await Until.True(() => b.S.State("up") == "done");
        Assert.Equal(big, up.ToArray());
        b.R.On(Ev("down", "file.push", J.Obj(("path", b.T["work/new.bin"]), ("file", "f_down"), ("size", big.Length))));
        await Until.True(() => b.S.State("down") == "done");
        Assert.Equal(big, File.ReadAllBytes(b.T["work/new.bin"]));
        b.R.On(Ev("short", "file.push", J.Obj(("path", b.T["work/short.bin"]), ("file", "f_down"), ("size", big.Length + 5))));
        await Until.True(() => b.S.State("short") == "failed");
        Assert.Equal(["big.bin", "new.bin"], Directory.GetFiles(b.T["work"]).Select(Path.GetFileName).Order());
    });

    [Fact]
    public void A_picture_of_the_screen_goes_as_a_file() => With(async b =>
    {
        Allow(b, Parts.Screen);
        byte[]? got = null;
        b.S.Beetle.On("PUT", "/api/phone/devices/pc-12345678/files/f_shot*", a => { got = a.Raw; return J.Obj(("have", a.Raw.Length)); });
        b.Pc.Doing = _ => (J.Obj(("width", 1)), [1, 2, 3]);
        b.R.On(Ev("s", "screenshot", J.Obj(("file", "f_shot"))));
        await Until.True(() => b.S.State("s") == "done");
        Assert.Equal([1, 2, 3], got!);
    });

    [Fact]
    public void Secrets_in_Beetles_environment_stay_with_Beetle() => With(async b =>
    {
        Environment.SetEnvironmentVariable("SOME_TEST_TOKEN", "do-not-pass");
        Allow(b, Parts.Terminal);
        b.R.On(Cmd("j", "env", "set"));
        await Until.True(() => b.S.State("j") == "done");
        Assert.DoesNotContain("do-not-pass", b.S.Output("j"));
    });

    [Fact]
    public void Keys_are_what_a_terminal_hears()
    {
        Assert.Equal(("\r", "\x03", "\x1b[A", "\x1bx", ""), (Keys.Bytes("enter"), Keys.Bytes("ctrl-c"), Keys.Bytes("up"), Keys.Bytes("alt-x"), Keys.Bytes("nonsense")));
    }
}
