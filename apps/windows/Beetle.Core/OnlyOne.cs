using System.Diagnostics;
using System.IO.Pipes;

namespace Beetle.Core;

/// <summary>What became of a Beetle that was just started.</summary>
public enum Became
{
    /// <summary>It is Beetle now: no other runs.</summary>
    Here,
    /// <summary>Another one runs, was told what this one was opened with, and its window is up.</summary>
    There,
    /// <summary>Another one is there, and it never answered.</summary>
    Nowhere,
}

/// <summary>
/// One Beetle at a time, and no click on its button lost. The one that runs holds a name; one started after it says what it was
/// opened with and waits until the other's window is up. A Beetle that is just ending does not answer: the new one waits for
/// it to be gone and then opens itself. (It used to hand its click to the ending one and leave, so nothing came up; and while it
/// tried it kept the name alive, so that the next click was lost as well.)
/// </summary>
public sealed class OnlyOne(string name) : IDisposable
{
    private const int Most = 1 << 20;
    // Who owns it is Beetle; that it exists says nothing, as everyone who asks has it open too. Windows gives it on when a process ends, however that was.
    private readonly Mutex _one = new(false, name);
    private readonly CancellationTokenSource _over = new();
    private bool _mine;

    /// <summary>Takes the place, as soon as it is free. It belongs to the thread that asked.</summary>
    public bool Take(TimeSpan wait)
    {
        if (_mine) return true;
        try { _mine = _one.WaitOne(wait); } catch (AbandonedMutexException) { _mine = true; }
        return _mine;
    }

    /// <param name="words">What it was opened with.</param>
    /// <param name="may">Asked before another Beetle is told: Windows lets a window come to the front only when whoever was clicked allows it.</param>
    /// <param name="slow">Once, when it is not done within <paramref name="soon"/>: whoever clicked has to see that something happens.</param>
    public Became Open(string[] words, Action? may = null, Action? slow = null, TimeSpan? soon = null, TimeSpan? most = null)
    {
        var since = Stopwatch.StartNew();
        var last = most ?? TimeSpan.FromSeconds(20);
        var late = soon ?? TimeSpan.FromMilliseconds(200);
        void Look() { if (slow is not null && since.Elapsed >= late) { slow(); slow = null; } }
        while (true)
        {
            if (Take(TimeSpan.Zero)) return Became.Here;
            if (Tell(words, may, last - since.Elapsed, Look)) return Became.There;
            Look();
            if (Take(TimeSpan.FromMilliseconds(50))) return Became.Here;
            if (since.Elapsed >= last) return Became.Nowhere;
        }
    }

    /// <summary>Tells the Beetle that runs, and waits for its window. False when it did not answer, or went instead.</summary>
    public bool Tell(string[] words, Action? may = null, TimeSpan? most = null, Action? waiting = null)
    {
        var since = Stopwatch.StartNew();
        var last = most ?? TimeSpan.FromSeconds(4);
        var said = (byte[])[.. J.Texts(words).Utf8(), (byte)'\n'];
        try
        {
            using var p = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.CurrentUserOnly | PipeOptions.Asynchronous);
            p.Connect(150);
            may?.Invoke();
            p.Write(said);
            p.Flush();
            var b = new byte[1];
            var answer = p.ReadAsync(b, 0, 1);
            while (!answer.Wait(50)) { waiting?.Invoke(); if (since.Elapsed >= last) return false; }
            return answer.Result == 1 && b[0] == Up;
        }
        catch (UnauthorizedAccessException) { return Older(said, may); }
        catch (Exception e) when (e is TimeoutException or IOException or AggregateException) { return false; }
    }

    // One from before this: it only listens, and can't say when its window is up.
    private bool Older(byte[] said, Action? may)
    {
        try
        {
            using var p = new NamedPipeClientStream(".", name, PipeDirection.Out, PipeOptions.CurrentUserOnly);
            p.Connect(150);
            may?.Invoke();
            p.Write(said);
            return true;
        }
        catch (Exception e) when (e is TimeoutException or IOException or UnauthorizedAccessException) { return false; }
    }

    private const byte Up = 1;

    /// <summary>Hears those that are started from here on. <paramref name="take"/> says whether the window is up with what they were opened with.</summary>
    /// <remarks>It can be reached as soon as this returns. The first line used to be opened later, by a thread of its own: a click
    /// that came before found nobody, waited a fifth of a second and tried again, and longer on a PC that was busy.</remarks>
    public void Listen(Func<string[], Task<bool>> take)
    {
        NamedPipeServerStream? p = null;
        try { p = Line(); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* tried again below */ }
        _ = Task.Run(async () =>
        {
            while (true)
            {
                try
                {
                    if (_over.IsCancellationRequested) return;
                    p ??= Line();
                    await p.WaitForConnectionAsync(_over.Token).ConfigureAwait(false);
                    _ = Hear(p, take);
                    p = null;
                }
                catch (OperationCanceledException) { }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { await Task.Delay(100).ConfigureAwait(false); }
                finally { if (p is not null) await p.DisposeAsync().ConfigureAwait(false); p = null; }
            }
        });
    }

    // Several at once: one that waits for the first window holds up none of the others.
    private NamedPipeServerStream Line() => new(name, PipeDirection.InOut, NamedPipeServerStream.MaxAllowedServerInstances, PipeTransmissionMode.Byte, PipeOptions.CurrentUserOnly | PipeOptions.Asynchronous);

    private async Task Hear(NamedPipeServerStream p, Func<string[], Task<bool>> take)
    {
        await using var line = p.ConfigureAwait(false);
        try
        {
            using var m = new MemoryStream();
            var b = new byte[8192];
            using (var soon = CancellationTokenSource.CreateLinkedTokenSource(_over.Token))
            {
                soon.CancelAfter(5000);
                for (int n; m.Length < Most && (n = await p.ReadAsync(b, soon.Token).ConfigureAwait(false)) > 0;) { m.Write(b, 0, n); if (b[n - 1] == '\n') break; }
            }
            if (J.Parse(m.ToArray()) is not { } j || !await take([.. j.Strings()]).WaitAsync(_over.Token).ConfigureAwait(false)) return;
            await p.WriteAsync(new[] { Up }, _over.Token).ConfigureAwait(false);
            // Until it was read: the line closes with this.
            using var read = new CancellationTokenSource(2000);
            _ = await p.ReadAsync(b, read.Token).ConfigureAwait(false);
        }
        catch (Exception e) when (e is IOException or OperationCanceledException or ObjectDisposedException or InvalidOperationException) { }
    }

    /// <summary>It is ending: nobody is answered any more, so whoever is started now waits for the place and takes it.</summary>
    public void Ends() { try { _over.Cancel(); } catch (ObjectDisposedException) { } }

    /// <summary>Gives the place on. A Beetle that ends just ends: then it is given on once nothing of it is left.</summary>
    public void Dispose()
    {
        Ends();
        if (_mine) try { _one.ReleaseMutex(); } catch (ApplicationException) { }
        _mine = false;
        _one.Dispose();
    }
}
