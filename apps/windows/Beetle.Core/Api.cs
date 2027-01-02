using System.Net;
using System.Net.Http.Headers;
using System.Runtime.CompilerServices;
using System.Text;

namespace Beetle.Core;

/// <summary>What Beetle said went wrong: <c>{ error: { code, message, hint } }</c>, or a network failure (status 0).</summary>
public sealed class ApiError(int status, string code, string message, string? hint = null, J? body = null) : Exception(message)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
    public string? Hint { get; } = hint;
    public J Body { get; } = body ?? J.Null;

    /// <summary>Their organization doesn't allow an app that Beetle needs. Every address of that account says so until it does.</summary>
    public const string NotAllowed = "organization_blocks_app";

    public bool Offline => Status == 0;
    /// <summary>No connection, or Beetle busy: worth another try by itself.</summary>
    public bool Soft => Status == 0 || Status >= 500;
    /// <summary>A route this Beetle does not have yet (a plain 404), not a thing that was not found.</summary>
    public bool NotThere => Status == 404 && Code is "http_404" or "not_found" && Body["error"].Said("hint") is null;
    public string Saying => Hint.IsBlank() ? Message : $"{Message} {Hint}";

    public static ApiError Unreachable() => new(0, "offline", "Can’t reach Beetle right now.", "Check your connection.");
}

public static class Saying
{
    /// <summary>What to tell the carbon about any failure.</summary>
    public static string Of(Exception e) => e is ApiError a ? a.Saying : "Something went wrong. Try again.";
}

/// <summary>
/// Beetle's API, as this PC's sign-in. Every request carries the session as Beetle's own cookie, and
/// only to Beetle: never to another host (a picture's link, say).
/// </summary>
public sealed class Api : IDisposable
{
    public const string Live = "https://beetle.teamofsilicons.com";

    private readonly SessionStore _store;
    private readonly string _agent;
    private readonly HttpClient _http;

    /// <summary>Beetle answered 401: the sign-in ended (signed out elsewhere, or by Silicon Accounts).</summary>
    public event Action? SignedOut;
    /// <summary>Their organization doesn't allow an app that Beetle needs: its name, if it was said. The sign-in goes on.</summary>
    public event Action<string>? Blocked;
    // Only the sign-in in use can end: an answer to the one before it says nothing about this one.
    private void Ended(HttpRequestMessage asked)
    {
        if (_store.Current is { } s && asked.Options.TryGetValue(By, out var sid) && sid == s.Sid) SignedOut?.Invoke();
    }
    private static readonly HttpRequestOptionsKey<string> By = new("by");
    /// <summary>What Beetle gave this PC to keep when somebody here was turned away (<see cref="Trust.Kept"/>).</summary>
    internal Func<string?>? Age { get; init; }
    /// <summary>This account has something to settle first, or can't use Beetle now. True: even the feed says so.</summary>
    public event Action<bool>? Stands;
    /// <summary>The accounts signed in here beside this one. Only what is about the whole PC says them.</summary>
    internal Func<IEnumerable<SignIn>>? Beside { get; init; }
    private static readonly string[] OfTheDevice = ["/api/feed", "/api/device/", "/api/trust", "/api/auth/", "/api/phone/devices/"];
    /// <summary>The build Beetle says it is, when an answer carries it.</summary>
    public string? Build { get; private set; }

    public Api(SessionStore store, string server, string version = "dev", HttpMessageHandler? handler = null)
    {
        _store = store;
        Server = server.TrimEnd('/');
        _agent = $"BeetleWindows/{version}";
        _http = new HttpClient(handler ?? new SocketsHttpHandler
        {
            UseCookies = false, AllowAutoRedirect = false, AutomaticDecompression = DecompressionMethods.All,
            ConnectTimeout = TimeSpan.FromSeconds(15), PooledConnectionIdleTimeout = TimeSpan.FromSeconds(60),
            MaxConnectionsPerServer = 24, KeepAlivePingDelay = TimeSpan.FromSeconds(30),
        })
        { Timeout = Timeout.InfiniteTimeSpan };
    }

    /// <summary>The Beetle a new sign-in goes to.</summary>
    public string Server { get; set; }
    /// <summary>The Beetle the sign-in came from; before signing in, the one this app was started for.</summary>
    public string Base => _store.Current?.Base ?? Server;

    public Uri Url(string path) => new(path.StartsWith("http", StringComparison.OrdinalIgnoreCase) ? path : Base + path);

    private HttpRequestMessage Make(HttpMethod method, string path, SignIn? by = null)
    {
        var req = new HttpRequestMessage(method, Url(path));
        req.Headers.TryAddWithoutValidation("User-Agent", _agent);
        // The sign-in goes to Beetle itself and nowhere else: same scheme, host and port.
        if (Uri.Compare(req.RequestUri, new Uri(Base), UriComponents.SchemeAndServer, UriFormat.Unescaped, StringComparison.OrdinalIgnoreCase) != 0) return req;
        // This app knows organizations, and the steps before Beetle opens: Beetle tells it of them.
        req.Headers.TryAddWithoutValidation("Beetle-Knows", "orgs, trust");
        if (Age?.Invoke() is { Length: > 0 } keep) req.Headers.TryAddWithoutValidation("Beetle-Age", keep);
        if ((by ?? _store.Current) is not { } s) return req;
        req.Options.Set(By, s.Sid);
        var also = by is null && Beside is { } all && OfTheDevice.Any(d => req.RequestUri!.AbsolutePath.StartsWith(d, StringComparison.Ordinal)) ? string.Join('.', all().Where(o => o.Base == s.Base && !o.Same(s)).Select(o => o.Sid).Take(SignIns.Most - 1)) : "";
        req.Headers.TryAddWithoutValidation("Cookie", also.Length == 0 ? $"beetle_sid={s.Sid}" : $"beetle_sid={s.Sid}; beetle_also={also}");
        return req;
    }

    public Task<J> Get(string path, CancellationToken ct = default) => Request("GET", path, null, ct);
    public Task<J> Post(string path, J? body = null, CancellationToken ct = default) => Request("POST", path, body, ct);
    public Task<J> Put(string path, J body, CancellationToken ct = default) => Request("PUT", path, body, ct);
    public Task<J> Patch(string path, J body, CancellationToken ct = default) => Request("PATCH", path, body, ct);
    public Task<J> Delete(string path, J? body = null, CancellationToken ct = default) => Request("DELETE", path, body, ct);

    /// <param name="by">Another sign-in than the one in use: the one before it, to end it.</param>
    /// <param name="seconds">How long to wait: a few answers take minutes (deploying a silicon installs its apps first).</param>
    public async Task<J> Request(string method, string path, J? body = null, CancellationToken ct = default, int seconds = 45, SignIn? by = null)
    {
        using var req = Make(new HttpMethod(method), path, by);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (body is not null || method is "POST" or "PUT" or "PATCH")
        {
            req.Content = new ByteArrayContent((body ?? J.Obj()).Utf8());
            req.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json") { CharSet = "utf-8" };
        }
        return await Send(req, seconds, ct);
    }

    private async Task<J> Send(HttpRequestMessage req, int seconds, CancellationToken ct)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(TimeSpan.FromSeconds(seconds));
        try
        {
            using var res = await _http.SendAsync(req, HttpCompletionOption.ResponseContentRead, limit.Token).ConfigureAwait(false);
            var data = await res.Content.ReadAsByteArrayAsync(limit.Token).ConfigureAwait(false);
            return Read(req, res, data);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or IOException) { throw ApiError.Unreachable(); }
    }

    private void Refuses(HttpRequestMessage asked, J? err, bool feed = false)
    {
        if (err?.S("code") == ApiError.NotAllowed) Blocked?.Invoke(err["details"].Said("app") ?? "");
        else if (Trust.Stops(err?.Said("code")) && _store.Current is { } s && asked.Options.TryGetValue(By, out var sid) && sid == s.Sid) Stands?.Invoke(feed);
    }

    private J Read(HttpRequestMessage req, HttpResponseMessage res, byte[] data)
    {
        if (res.Headers.TryGetValues("x-beetle-build", out var b)) Build = b.FirstOrDefault() ?? Build;
        var json = J.Parse(data);
        var status = (int)res.StatusCode;
        if (status is >= 200 and < 300) return json ?? J.Null;
        if (status == 401) Ended(req);
        var err = json?["error"] ?? J.Null;
        if (status == 403) Refuses(req, err);
        throw new ApiError(status, err.Said("code") ?? $"http_{status}", err.Said("message") ?? $"Beetle answered {status}.", err.So("hint"), json);
    }

    /// <summary>Sends a file as the body itself, as Beetle's upload routes take it. <paramref name="sent"/> hears how many bytes have left.</summary>
    public async Task<J> Upload(string path, string mime, string name, Stream file, CancellationToken ct = default, Action<long, long>? sent = null, string method = "POST")
    {
        using var req = Make(new HttpMethod(method), path);
        req.Headers.TryAddWithoutValidation("X-Name", name.Enc());
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        req.Content = new Counted(file, sent);
        req.Content.Headers.TryAddWithoutValidation("Content-Type", mime.IsBlank() ? "application/octet-stream" : mime);
        return await Send(req, 3600, ct);
    }

    private sealed class Counted(Stream file, Action<long, long>? sent) : HttpContent
    {
        protected override Task SerializeToStreamAsync(Stream to, TransportContext? _) => SerializeToStreamAsync(to, _, default);

        protected override async Task SerializeToStreamAsync(Stream to, TransportContext? _, CancellationToken ct)
        {
            var piece = new byte[64 * 1024];
            long gone = 0;
            int n;
            while ((n = await file.ReadAsync(piece, ct).ConfigureAwait(false)) > 0)
            {
                await to.WriteAsync(piece.AsMemory(0, n), ct).ConfigureAwait(false);
                sent?.Invoke(gone += n, file.Length);
            }
        }

        protected override bool TryComputeLength(out long length) { length = file.CanSeek ? file.Length - file.Position : 0; return file.CanSeek; }
    }

    /// <summary>Bytes from Beetle or a public address (a picture, a file), with how much has come. <paramref name="named"/> hears what the answer calls it, or only its ending.</summary>
    public async Task Download(string path, Stream to, CancellationToken ct = default, Action<long, long?>? got = null, Action<string>? named = null)
    {
        var at = Url(path);
        try
        {
            for (var hop = 0; ; hop++)
            {
                using var req = Make(HttpMethod.Get, at.AbsoluteUri);
                using var res = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
                if ((int)res.StatusCode is 301 or 302 or 303 or 307 or 308 && res.Headers.Location is { } next && hop < 5) { at = new Uri(at, next); continue; }
                if (!res.IsSuccessStatusCode) { Read(req, res, await res.Content.ReadAsByteArrayAsync(ct).ConfigureAwait(false)); return; }
                var size = res.Content.Headers.ContentLength;
                var d = res.Content.Headers.ContentDisposition;
                if (((d?.FileNameStar ?? d?.FileName)?.Trim('"').OrNull() ?? Mimes.Ending(res.Content.Headers.ContentType?.MediaType)) is { } called) named?.Invoke(called);
                await using var from = await res.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
                var piece = new byte[64 * 1024];
                long have = 0;
                int n;
                while ((n = await from.ReadAsync(piece, ct).ConfigureAwait(false)) > 0)
                {
                    await to.WriteAsync(piece.AsMemory(0, n), ct).ConfigureAwait(false);
                    got?.Invoke(have += n, size);
                }
                return;
            }
        }
        catch (Exception e) when (e is HttpRequestException or IOException) { throw ApiError.Unreachable(); }
    }

    public async Task<byte[]> Bytes(string path, CancellationToken ct = default)
    {
        using var ms = new MemoryStream();
        await Download(path, ms, ct);
        return ms.ToArray();
    }

    // ---------- live ----------

    /// <summary>Said each time a stream is (re)connected: whoever reads it reads the state again then.</summary>
    public const string Opened = "_open";
    public const string Dropped = "_disconnected";

    /// <summary>
    /// A Beetle event stream, followed for as long as it is read. It opens again by itself after a drop,
    /// waiting a little longer each time. A named event (<c>event: job</c>) that says no type of its own takes its name.
    /// </summary>
    /// <param name="stopAt404">Give up when this Beetle does not have the route (yet).</param>
    public async IAsyncEnumerable<J> Stream(string path, [EnumeratorCancellation] CancellationToken ct = default, bool stopAt404 = false, TimeSpan? firstWait = null)
    {
        var attempt = 0;
        while (!ct.IsCancellationRequested)
        {
            HttpResponseMessage? res = null;
            StreamReader? reader = null;
            try
            {
                using var req = Make(HttpMethod.Get, path);
                req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));
                using var opening = CancellationTokenSource.CreateLinkedTokenSource(ct);
                opening.CancelAfter(TimeSpan.FromSeconds(30));
                res = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, opening.Token).ConfigureAwait(false);
                if (res.StatusCode == HttpStatusCode.Unauthorized) { Ended(req); res.Dispose(); yield break; }
                if (res.StatusCode == HttpStatusCode.NotFound && stopAt404) { res.Dispose(); yield break; }
                if (res.IsSuccessStatusCode) reader = new StreamReader(await res.Content.ReadAsStreamAsync(ct).ConfigureAwait(false), Encoding.UTF8);
                else
                {
                    if (res.StatusCode == HttpStatusCode.Forbidden) Refuses(req, J.Parse(await res.Content.ReadAsByteArrayAsync(opening.Token).ConfigureAwait(false))?["error"], path.StartsWith("/api/feed", StringComparison.Ordinal));
                    res.Dispose();
                    res = null;
                }
            }
            catch (Exception e) when (e is HttpRequestException or IOException || e is OperationCanceledException && !ct.IsCancellationRequested) { res?.Dispose(); res = null; }
            catch (OperationCanceledException) { res?.Dispose(); yield break; }

            if (reader is not null)
            {
                attempt = 0;
                yield return J.Obj(("type", Opened));
                var data = new StringBuilder();
                string? named = null;
                while (true)
                {
                    string? line;
                    // Beetle says something every 25 seconds, so 75 of silence means the line is gone.
                    using (var quiet = CancellationTokenSource.CreateLinkedTokenSource(ct))
                    {
                        quiet.CancelAfter(TimeSpan.FromSeconds(75));
                        try { line = await reader.ReadLineAsync(quiet.Token).ConfigureAwait(false); }
                        catch (Exception e) when (e is IOException or HttpRequestException or OperationCanceledException or ObjectDisposedException) { line = null; }
                    }
                    if (line is null) break;
                    if (line.Length == 0)
                    {
                        if (data.Length > 0 && J.Parse(data.ToString()) is { IsObject: true } ev)
                            yield return named is not null && ev.Type.Length == 0 ? ev.With("type", named) : ev;
                        else if (named is not null && data.Length == 0) yield return J.Obj(("type", named));
                        data.Clear();
                        named = null;
                    }
                    else if (line.StartsWith("data:", StringComparison.Ordinal)) { if (data.Length > 0) data.Append('\n'); data.Append(line.AsSpan(line.Length > 5 && line[5] == ' ' ? 6 : 5)); }
                    else if (line.StartsWith("event:", StringComparison.Ordinal)) named = line[6..].Trim();
                }
                reader.Dispose();
                res?.Dispose();
            }
            if (ct.IsCancellationRequested) yield break;
            yield return J.Obj(("type", Dropped));
            var wait = attempt == 0 && firstWait is { } f ? f : TimeSpan.FromSeconds(Math.Min(30, Math.Pow(2, Math.Min(attempt, 5))));
            attempt++;
            try { await Task.Delay(wait, ct).ConfigureAwait(false); } catch (OperationCanceledException) { yield break; }
        }
    }

    public void Dispose() => _http.Dispose();
}
