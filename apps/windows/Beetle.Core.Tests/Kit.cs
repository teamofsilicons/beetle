using System.Collections.Concurrent;
using System.Net;
using System.Text;
using Beetle.Core;

namespace Beetle.Core.Tests;

/// <summary>One thread that runs everything posted to it, as the window's does.</summary>
public sealed class Pump : SynchronizationContext
{
    private readonly BlockingCollection<(SendOrPostCallback, object?)> _queue = [];
    public override void Post(SendOrPostCallback d, object? state) { try { _queue.Add((d, state)); } catch (InvalidOperationException) { } }
    public override void Send(SendOrPostCallback d, object? state) => throw new NotSupportedException();

    public static void Run(Func<Task> what, int seconds = 30)
    {
        var was = Current;
        var pump = new Pump();
        SetSynchronizationContext(pump);
        try
        {
            var t = what();
            t.ContinueWith(_ => pump._queue.CompleteAdding(), TaskScheduler.Default);
            var until = DateTime.UtcNow.AddSeconds(seconds);
            while (!pump._queue.IsCompleted)
            {
                if (pump._queue.TryTake(out var x, 50)) x.Item1(x.Item2);
                if (DateTime.UtcNow > until) throw new TimeoutException("The test did not end in time.");
            }
            t.GetAwaiter().GetResult();
        }
        finally { SetSynchronizationContext(was); }
    }
}

/// <summary>Not sealed at all, but told apart from what was never sealed.</summary>
public sealed class PlainSeal : ISeal
{
    public byte[] Seal(byte[] plain) => [.. "seal"u8, .. plain.Select(b => (byte)(b ^ 0x5a))];
    public byte[]? Open(byte[] kept) => kept.AsSpan().StartsWith("seal"u8) ? kept.Skip(4).Select(b => (byte)(b ^ 0x5a)).ToArray() : null;
}

public sealed class Temp : IDisposable
{
    public string Dir { get; } = Path.Combine(Path.GetTempPath(), "beetle-tests", Guid.NewGuid().ToString("N"));
    public Temp() => Directory.CreateDirectory(Dir);
    public string this[string name] => Path.Combine(Dir, name);
    public void Dispose() { try { Directory.Delete(Dir, true); } catch (IOException) { } }
}

/// <summary>A Beetle that answers what a test tells it to.</summary>
public sealed class FakeBeetle : HttpMessageHandler
{
    public sealed record Asked(string Method, string Path, J Body, byte[] Raw, HttpRequestMessage Request);
    private readonly List<(string Method, string Path, Func<Asked, object> Answer)> _routes = [];
    public ConcurrentQueue<Asked> Heard { get; } = [];
    public volatile bool Offline;

    public FakeBeetle On(string method, string path, Func<Asked, object> answer) { lock (_routes) _routes.Insert(0, (method, path, answer)); return this; }
    public FakeBeetle On(string method, string path, J answer) => On(method, path, _ => answer);

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
    {
        await Task.Yield();
        if (Offline) throw new HttpRequestException("offline");
        var raw = req.Content is null ? [] : await req.Content.ReadAsByteArrayAsync(ct);
        var a = new Asked(req.Method.Method, req.RequestUri!.PathAndQuery, J.Parse(raw) ?? J.Null, raw, req);
        Heard.Enqueue(a);
        Func<Asked, object>? answer;
        lock (_routes) answer = _routes.FirstOrDefault(r => r.Method == a.Method && (r.Path.EndsWith('*') ? a.Path.StartsWith(r.Path[..^1], StringComparison.Ordinal) : r.Path == a.Path || r.Path == req.RequestUri.AbsolutePath)).Answer;
        var got = answer?.Invoke(a) ?? new HttpResponseMessage(HttpStatusCode.NotFound) { Content = new StringContent("""{"error":{"code":"not_found","message":"There is nothing here."}}""") };
        if (got is Task<J> later) got = await later;
        return got switch
        {
            HttpResponseMessage m => m,
            Pipe p => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StreamContent(p.Open()) },
            byte[] b => new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(b) },
            J j => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(j.ToString(), Encoding.UTF8, "application/json") },
            _ => throw new InvalidOperationException(),
        };
    }

    public static HttpResponseMessage Wrong(int status, string code, string message, string? hint = null) =>
        new((HttpStatusCode)status) { Content = new StringContent(J.Obj(("error", J.Obj(("code", code), ("message", message), ("hint", hint)))).ToString()) };

    /// <summary>An event stream a test writes to, and can cut.</summary>
    public sealed class Pipe
    {
        private Flow _flow = new();
        private readonly TaskCompletionSource _opened = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public int Times { get; private set; }
        public Task Opened => _opened.Task;
        internal Stream Open() { if (Times++ > 0) _flow = new(); _opened.TrySetResult(); return _flow; }
        public Task Send(string raw) { _flow.Bytes.Writer.TryWrite(Encoding.UTF8.GetBytes(raw)); return Task.CompletedTask; }
        public Task Send(J ev) => Send($"event: {ev.Type}\ndata: {ev}\n\n");
        public void Cut() => _flow.Bytes.Writer.TryComplete();

        private sealed class Flow : Stream
        {
            public readonly System.Threading.Channels.Channel<byte[]> Bytes = System.Threading.Channels.Channel.CreateUnbounded<byte[]>();
            private byte[] _now = [];
            private int _at;
            public override async ValueTask<int> ReadAsync(Memory<byte> into, CancellationToken ct = default)
            {
                if (_at >= _now.Length)
                {
                    if (!await Bytes.Reader.WaitToReadAsync(ct) || !Bytes.Reader.TryRead(out var next)) return 0;
                    (_now, _at) = (next, 0);
                }
                var n = Math.Min(into.Length, _now.Length - _at);
                _now.AsMemory(_at, n).CopyTo(into);
                _at += n;
                return n;
            }
            public override Task<int> ReadAsync(byte[] b, int offset, int count, CancellationToken ct) => ReadAsync(b.AsMemory(offset, count), ct).AsTask();
            public override int Read(byte[] b, int offset, int count) => ReadAsync(b.AsMemory(offset, count)).AsTask().GetAwaiter().GetResult();
            public override bool CanRead => true;
            public override bool CanSeek => false;
            public override bool CanWrite => false;
            public override long Length => throw new NotSupportedException();
            public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
            public override void Flush() { }
            public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
            public override void SetLength(long value) => throw new NotSupportedException();
            public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        }
    }
}

public static class Until
{
    public static async Task True(Func<bool> what, string saying = "It never came to be.", double seconds = 10)
    {
        var until = DateTime.UtcNow.AddSeconds(seconds);
        while (!what()) { if (DateTime.UtcNow > until) Assert.Fail(saying); await Task.Delay(15); }
    }
}

public static class Make
{
    public static Hub Hub(Temp at, FakeBeetle beetle, bool signedIn = true)
    {
        var hub = new Hub(new Places(at["beetle"]), new PlainSeal(), "https://beetle.test", "test", beetle);
        if (signedIn) hub.Session.Save(new SignIn("https://beetle.test", "sid-1", "c:ana"));
        return hub;
    }
}
