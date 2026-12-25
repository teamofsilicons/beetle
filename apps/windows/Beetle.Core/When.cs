using System.Globalization;

namespace Beetle.Core;

/// <summary>Times as Beetle's lists show them: the time today, then the day this week, then the date.</summary>
public static class When
{
    public static DateTimeOffset? Parse(string? iso) =>
        !string.IsNullOrEmpty(iso) && DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var t) ? t : null;

    public static string Iso(DateTimeOffset? t = null) => (t ?? DateTimeOffset.UtcNow).UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

    public static string Short(string? iso, DateTimeOffset? now = null)
    {
        if (Parse(iso) is not { } t) return "";
        var local = t.ToLocalTime();
        var today = (now ?? DateTimeOffset.Now).ToLocalTime().Date;
        if (local.Date == today) return local.ToString("t");
        if (local.Date > today.AddDays(-7)) return local.ToString("ddd");
        return local.ToString("d MMM");
    }

    public static string Clock(string? iso) => Parse(iso) is { } t ? t.ToLocalTime().ToString("t") : "";
    public static string? Exact(string? iso) => Parse(iso) is { } t ? $"{t.ToLocalTime():d MMM yyyy}, {t.ToLocalTime():t}" : null;

    /// <summary>The line between days in a chat: "Today", "Yesterday", or the date.</summary>
    public static string DayLine(string? iso, DateTimeOffset? now = null)
    {
        if (Parse(iso) is not { } t) return "";
        var day = t.ToLocalTime().Date;
        var today = (now ?? DateTimeOffset.Now).ToLocalTime().Date;
        return day == today ? "Today" : day == today.AddDays(-1) ? "Yesterday" : day.ToString("dddd d MMMM");
    }

    public static bool SameDay(string? a, string? b) => Parse(a) is { } x && Parse(b) is { } y && x.ToLocalTime().Date == y.ToLocalTime().Date;
    public static double MinutesApart(string? a, string? b) => Parse(a) is { } x && Parse(b) is { } y ? Math.Abs((x - y).TotalMinutes) : double.MaxValue;

    /// <summary>"2 h 14 min", "3 days", "40 min": how long until a limit starts over.</summary>
    public static string Until(string? iso, DateTimeOffset? now = null)
    {
        if (Parse(iso) is not { } t) return "";
        var s = (t - (now ?? DateTimeOffset.UtcNow)).TotalSeconds;
        if (s <= 60) return "under a minute";
        if (s < 3600) return $"{Math.Round(s / 60)} min";
        if (s < 86400)
        {
            var h = (int)(s / 3600);
            var m = (int)Math.Round(s % 3600 / 60);
            return m > 0 ? $"{h} h {m} min" : $"{h} h";
        }
        var d = (int)Math.Round(s / 86400);
        return $"{d} day{(d == 1 ? "" : "s")}";
    }

    public static string Ago(string? iso, DateTimeOffset? now = null)
    {
        if (Parse(iso) is not { } t) return "never";
        var s = ((now ?? DateTimeOffset.UtcNow) - t).TotalSeconds;
        if (s < 60) return "just now";
        if (s < 3600) return $"{(int)(s / 60)} min ago";
        if (s < 86400) return $"{(int)(s / 3600)} h ago";
        return Short(iso, now);
    }

    /// <summary>"40 seconds", "10 minutes", "2 hours"</summary>
    public static string Length(TimeSpan t)
    {
        static string Of(double n, string one) => $"{(int)Math.Round(n)} {one}{((int)Math.Round(n) == 1 ? "" : "s")}";
        return t.TotalSeconds < 90 ? Of(t.TotalSeconds, "second") : t.TotalMinutes < 90 ? Of(t.TotalMinutes, "minute") : t.TotalHours < 48 ? Of(t.TotalHours, "hour") : Of(t.TotalDays, "day");
    }

    public static string Duration(int ms) { var s = Math.Max(0, ms / 1000); return $"{s / 60}:{s % 60:00}"; }
}
