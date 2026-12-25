using System.Collections;
using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace Beetle.Core;

/// <summary>
/// Beetle's answers and events, read loosely: a field that is missing or of another type is just not
/// there, so a newer Beetle that adds or drops one never breaks this app. Never null itself, never changed.
/// </summary>
public sealed class J : IEquatable<J>
{
    private readonly object? _v;       // null, bool, double, string, List<J>, Dictionary<string, J>

    private J(object? v) => _v = v;

    public static readonly J Null = new(null);

    // ---------- reading ----------

    public J this[string key] => _v is Dictionary<string, J> o && o.TryGetValue(key, out var v) ? v : Null;
    public J this[int i] => _v is List<J> a && i >= 0 && i < a.Count ? a[i] : Null;

    public bool IsNull => _v is null;
    public bool IsObject => _v is Dictionary<string, J>;
    public bool IsArray => _v is List<J>;
    public bool IsText => _v is string;
    public bool IsNumber => _v is double;
    public bool IsBool => _v is bool;
    public bool Has(string key) => _v is Dictionary<string, J> o && o.ContainsKey(key);

    /// <summary>Any primitive as text; null for null, lists and objects.</summary>
    public string? Text => _v switch
    {
        string s => s,
        double d => NumberText(d),
        bool b => b ? "true" : "false",
        _ => null,
    };

    public double? Number => _v switch
    {
        double d => d,
        string s when double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) => d,
        _ => null,
    };

    public bool? Flag => _v is bool b ? b : null;
    public IReadOnlyList<J> Items => _v as List<J> ?? (IReadOnlyList<J>)[];
    public IReadOnlyDictionary<string, J> Fields => _v as Dictionary<string, J> ?? Empty;
    private static readonly Dictionary<string, J> Empty = new();

    public string S(string key) => this[key].Text ?? "";
    public string? So(string key) => this[key].Text;
    /// <summary>The text of a field, or null when it is missing or only spaces.</summary>
    public string? Said(string key) => this[key].Text is { } s && !string.IsNullOrWhiteSpace(s) ? s : null;
    public double? D(string key) => this[key].Number;
    public int? Io(string key) => this[key].Number is { } d && double.IsFinite(d) && Math.Abs(d) < int.MaxValue ? (int)d : null;
    public int I(string key) => Io(key) ?? 0;
    public long? Lo(string key) => this[key].Number is { } d && double.IsFinite(d) && Math.Abs(d) < 9e15 ? (long)d : null;
    public bool B(string key) => this[key]._v is true or "true";
    public string Type => S("type");

    public List<T> List<T>(string key, Func<J, T> make) => this[key].Items.Select(make).ToList();
    public T? Opt<T>(string key, Func<J, T> make) where T : class => this[key].IsObject ? make(this[key]) : null;
    public List<string> Strings(string key) => this[key].Strings();
    /// <summary>The texts of a list.</summary>
    public List<string> Strings() => Items.Select(x => x.Text).OfType<string>().ToList();

    // ---------- making ----------

    // A missing text or number is a missing field (Obj leaves it out); Null says null.
    public static implicit operator J?(string? s) => s is null ? null : new(s);
    public static implicit operator J?(int? n) => n is { } x ? new((double)x) : null;
    public static implicit operator J?(long? n) => n is { } x ? new((double)x) : null;
    public static implicit operator J?(double? n) => n is { } x ? new(x) : null;
    public static implicit operator J(bool b) => new(b);
    public static implicit operator J(int n) => new((double)n);
    public static implicit operator J(long n) => new((double)n);
    public static implicit operator J(double n) => new(n);

    public static J Arr(IEnumerable<J> items) => new(items.ToList());
    public static J Arr(params J[] items) => new(items.ToList());
    public static J Texts(IEnumerable<string> items) => new(items.Select(s => new J(s)).ToList());

    /// <summary>An object from pairs, leaving out the ones that are null. Use <see cref="Null"/> to say null.</summary>
    public static J Obj(params (string Key, J? Value)[] pairs)
    {
        var o = new Dictionary<string, J>();
        foreach (var (k, v) in pairs) if (v is not null) o[k] = v;
        return new(o);
    }

    public static J Obj(IEnumerable<KeyValuePair<string, J>> pairs) => new(new Dictionary<string, J>(pairs));

    /// <summary>This object with one field set (or, with null, taken out).</summary>
    public J With(string key, J? value)
    {
        var o = _v is Dictionary<string, J> was ? new Dictionary<string, J>(was) : new();
        if (value is null) o.Remove(key); else o[key] = value;
        return new(o);
    }

    /// <summary>This object with <paramref name="more"/> laid over it.</summary>
    public J Merge(J more)
    {
        if (_v is not Dictionary<string, J> a || more._v is not Dictionary<string, J> b) return more;
        var o = new Dictionary<string, J>(a);
        foreach (var (k, v) in b) o[k] = v;
        return new(o);
    }

    // ---------- text ----------

    public static J? Parse(ReadOnlySpan<byte> utf8)
    {
        if (utf8.IsEmpty) return null;
        try
        {
            var reader = new Utf8JsonReader(utf8, new JsonReaderOptions { MaxDepth = 128 });
            using var doc = JsonDocument.ParseValue(ref reader);
            return From(doc.RootElement);
        }
        catch (JsonException) { return null; }
    }

    public static J? Parse(string? text) => string.IsNullOrEmpty(text) ? null : Parse(Encoding.UTF8.GetBytes(text));

    private static J From(JsonElement e) => e.ValueKind switch
    {
        JsonValueKind.True => new(true),
        JsonValueKind.False => new(false),
        JsonValueKind.Number => new(e.TryGetDouble(out var d) ? d : 0.0),
        JsonValueKind.String => new(e.GetString()),
        JsonValueKind.Array => new(e.EnumerateArray().Select(From).ToList()),
        JsonValueKind.Object => FromObject(e),
        _ => Null,
    };

    private static J FromObject(JsonElement e)
    {
        var o = new Dictionary<string, J>();
        foreach (var p in e.EnumerateObject()) o[p.Name] = From(p.Value);
        return new(o);
    }

    private static readonly JsonWriterOptions Plain = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    private static readonly JsonWriterOptions Pretty = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping, Indented = true };

    public byte[] Utf8(bool indented = false)
    {
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms, indented ? Pretty : Plain)) Write(w);
        return ms.ToArray();
    }

    public override string ToString() => Encoding.UTF8.GetString(Utf8());
    public string Indented() => Encoding.UTF8.GetString(Utf8(true));

    private void Write(Utf8JsonWriter w)
    {
        switch (_v)
        {
            case null: w.WriteNullValue(); break;
            case bool b: w.WriteBooleanValue(b); break;
            case double d:
                if (d == Math.Floor(d) && Math.Abs(d) < 9e15) w.WriteNumberValue((long)d);
                else if (double.IsFinite(d)) w.WriteNumberValue(d);
                else w.WriteNullValue();
                break;
            case string s: w.WriteStringValue(s); break;
            case List<J> a:
                w.WriteStartArray();
                foreach (var x in a) x.Write(w);
                w.WriteEndArray();
                break;
            case Dictionary<string, J> o:
                w.WriteStartObject();
                foreach (var (k, x) in o) { w.WritePropertyName(k); x.Write(w); }
                w.WriteEndObject();
                break;
        }
    }

    private static string NumberText(double d) =>
        d == Math.Floor(d) && Math.Abs(d) < 1e15 ? ((long)d).ToString(CultureInfo.InvariantCulture) : d.ToString("R", CultureInfo.InvariantCulture);

    // ---------- the same ----------

    public bool Equals(J? other)
    {
        if (other is null) return false;
        if (ReferenceEquals(this, other)) return true;
        return (_v, other._v) switch
        {
            (null, null) => true,
            (List<J> a, List<J> b) => a.Count == b.Count && a.Zip(b).All(p => p.First.Equals(p.Second)),
            (Dictionary<string, J> a, Dictionary<string, J> b) => a.Count == b.Count && a.All(p => b.TryGetValue(p.Key, out var v) && p.Value.Equals(v)),
            ({ } a, { } b) => a.Equals(b),
            _ => false,
        };
    }

    public override bool Equals(object? obj) => obj is J j && Equals(j);
    public override int GetHashCode() => _v is null or ICollection ? 0 : _v.GetHashCode();
}

public static class Words
{
    public static bool IsBlank(this string? s) => string.IsNullOrWhiteSpace(s);
    public static string? OrNull(this string? s) => string.IsNullOrWhiteSpace(s) ? null : s;
    /// <summary>As a part of a path or a query value.</summary>
    public static string Enc(this string s) => Uri.EscapeDataString(s);

    /// <summary>"Location", "Location and Triggers", "Location, Bluetooth and Triggers"</summary>
    public static string Listed(IReadOnlyList<string> words) =>
        words.Count < 2 ? string.Concat(words) : $"{string.Join(", ", words.Take(words.Count - 1))} and {words[^1]}";

    /// <summary>"1 file", "3 files"</summary>
    public static string Count(int n, string what) => $"{n} {what}{(n == 1 ? "" : "s")}";

    public static string Bytes(long? n)
    {
        if (n is not > 0) return "";
        double kb = n.Value / 1024.0;
        if (kb < 1) return $"{n} B";
        if (kb < 1024) return $"{Math.Round(kb)} KB";
        if (kb < 1024 * 1024) return $"{(kb / 1024).ToString("0.0", CultureInfo.InvariantCulture)} MB";
        return $"{(kb / 1024 / 1024).ToString("0.0", CultureInfo.InvariantCulture)} GB";
    }

    public static string Clip(string? s, int max)
    {
        s ??= "";
        return s.Length <= max ? s : string.Concat(s.AsSpan(0, max - 1), "…");
    }
}
