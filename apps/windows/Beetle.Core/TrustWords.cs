using System.Globalization;
using System.Text.RegularExpressions;

namespace Beetle.Core;

/// <summary>What the pages about terms, reports, blocking and one's data do with the server's words: links in them, days and names filled in (docs/trust.md, "The shapes").</summary>
public static partial class TrustWords
{
    [GeneratedRegex(@"\[(\w+)\]")] private static partial Regex Named();
    [GeneratedRegex(@"\{(\w+)\}")] private static partial Regex Hole();
    [GeneratedRegex(@"[\s,،]*dddd[\s,،]*")] private static partial Regex Weekday();

    /// <summary>"[terms]" in a text is a link of <paramref name="links"/>. An address for emails is shown as such, so that it can be written down.</summary>
    public static List<(string Words, string? Link)> Pieces(string? text, J links)
    {
        var (all, at, t) = (new List<(string, string?)>(), 0, text ?? "");
        foreach (Match m in Named().Matches(t))
        {
            if (links.Said(m.Groups[1].Value) is not { } to) continue;
            if (m.Index > at) all.Add((t[at..m.Index], null));
            all.Add((to.StartsWith("mailto:", StringComparison.Ordinal) ? to[7..].Split('?')[0] : m.Groups[1].Value, to));
            at = m.Index + m.Length;
        }
        if (at < t.Length) all.Add((t[at..], null));
        return all;
    }

    /// <summary>"{name}" in a text, filled in. What isn't given stays.</summary>
    public static string Filled(string? text, params (string Key, string Value)[] with) =>
        Hole().Replace(text ?? "", m => with.FirstOrDefault(w => w.Key == m.Groups[1].Value).Value ?? m.Value);

    /// <summary>What stands before the first colon is bold.</summary>
    public static (string Bold, string After) Start(string text) => text.IndexOf(':') is var at and >= 0 ? (text[..(at + 1)], text[(at + 1)..]) : ("", text);

    // A birth date is of the calendar everybody signs with, also where the language's own counts other years.
    private static CultureInfo Plain(CultureInfo? by)
    {
        var c = by ?? CultureInfo.CurrentCulture;
        if (c.DateTimeFormat.Calendar is GregorianCalendar) return c;
        var own = (CultureInfo)c.Clone();
        if (own.OptionalCalendars.OfType<GregorianCalendar>().FirstOrDefault() is not { } usual) return CultureInfo.InvariantCulture;
        own.DateTimeFormat.Calendar = usual;
        return own;
    }

    /// <summary>A day as their language writes it, with the month as a word: "1990-03-04", "03-04" without a year, or a moment.</summary>
    public static string LongDay(string? at, CultureInfo? by = null)
    {
        var c = Plain(by);
        if (at is null) return "";
        if (at.Length == 5 && DateTime.TryParseExact("2000-" + at, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var yearly)) return yearly.ToString("M", c);
        var day = DateTime.TryParseExact(at, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : When.Parse(at)?.ToLocalTime().DateTime;
        return day?.ToString(Weekday().Replace(c.DateTimeFormat.LongDatePattern, " ").Trim(), c) ?? "";
    }

    public static string Time(string? at) => When.Parse(at)?.ToLocalTime().ToString("t", CultureInfo.CurrentCulture) ?? "";

    /// <summary>The day, the month and the year in the order their language writes them.</summary>
    public static IReadOnlyList<string> Order(CultureInfo? by = null)
    {
        var p = (by ?? CultureInfo.CurrentCulture).DateTimeFormat.ShortDatePattern;
        return [.. new[] { ("day", 'd'), ("month", 'M'), ("year", 'y') }.OrderBy(x => p.IndexOf(x.Item2)).Select(x => x.Item1)];
    }

    public static IReadOnlyList<string> Months(CultureInfo? by = null) => [.. Plain(by).DateTimeFormat.MonthNames.Take(12)];
    /// <summary>The next of a list that begins with a letter, after the one that is chosen and round to the first. Null: none does.</summary>
    public static int? Next(IReadOnlyList<string> all, int at, string letter)
    {
        if (letter.IsBlank()) return null;
        for (var n = 1; n <= all.Count; n++) if (all[(Math.Max(at, -1) + n) % all.Count].StartsWith(letter, StringComparison.CurrentCultureIgnoreCase)) return (Math.Max(at, -1) + n) % all.Count;
        return null;
    }

    /// <summary>Figures of any script as those the server reads, and nothing else of what was typed.</summary>
    public static string Digits(string? typed) => string.Concat((typed ?? "").Where(char.IsDigit).Select(c => (char)('0' + (int)char.GetNumericValue(c))));

    /// <summary>A day there was, up to today: "1990-03-04". Null: there is none like that. How old it makes somebody is for the server alone.</summary>
    public static string? Day(string day, string month, string year, DateTimeOffset? now = null)
    {
        if (Digits(year) is not { Length: 4 } y || !int.TryParse(Digits(day), out var d) || !int.TryParse(Digits(month), out var m)) return null;
        var text = $"{y}-{m:00}-{d:00}";
        return DateTime.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var at) && at <= (now ?? DateTimeOffset.UtcNow).UtcDateTime.AddDays(1) ? text : null;
    }

    public static string Size(double n) => n < 1e6 ? $"{Math.Max(1, Math.Round(n / 1e3)):0} KB" : n < 1e9 ? $"{(n / 1e6).ToString(n < 1e7 ? "0.#" : "0", CultureInfo.CurrentCulture)} MB" : $"{(n / 1e9).ToString("0.#", CultureInfo.CurrentCulture)} GB";
}
