using Beetle.Core.Computer;

namespace Beetle.App;

/// <summary>The app's parts, made once when it starts.</summary>
public static class Here
{
    public static Hub Hub { get; set; } = null!;
    public static Calls Calls { get; set; } = null!;
    public static PcLink Pc { get; set; } = null!;
    public static Updates Updates { get; set; } = null!;
    public static Views.Shell Shell { get; set; } = null!;
    public static Repo Repo => Hub.Repo;
    public static Api Api => Hub.Api;

    public static string Version => typeof(Here).Assembly.GetName().Version is { } v ? $"{v.Major}.{v.Minor}.{v.Build}" : "1.0.0";
    public static int Code => typeof(Here).Assembly.GetCustomAttributes(typeof(System.Reflection.AssemblyMetadataAttribute), false).Cast<System.Reflection.AssemblyMetadataAttribute>().FirstOrDefault(a => a.Key == "BeetleVersionCode")?.Value is { } v && int.TryParse(v, out var n) ? n : 1;

    /// <summary>Runs something of Beetle's and says what went wrong, if anything did.</summary>
    public static async void Do(Func<Task> what) { try { await what(); } catch (ApiError e) { Say.Line(e.Saying); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Say.Line(e.Message); } }
}
