using System.Windows.Automation;

namespace Beetle.App.Views;

/// <summary>Reporting a message, a person, a silicon, a group or an invitation: what is wrong, what our team will see of it, and thanks (Core/Trust.cs, <see cref="Reporting"/>).</summary>
public static class ReportSheet
{
    /// <summary>This Beetle takes reports.</summary>
    public static bool Can => Here.Repo.Me?.Terms == true;
    /// <summary>A quiet way to it where somebody decides about an invitation.</summary>
    public static Press? Quiet(J about) => !Can ? null : Begin.Big("Report", Kind.Quiet, () => Open(about)).Id("report");

    public static void Open(J about)
    {
        var m = new Reporting(Here.Hub, about);
        var box = new Border();
        ISheet s = null!;
        Border Loads() => new() { Child = new Dots().Middle(), Height = 90 };
        static TextBlock Help(string words) => Text(words, 14.5, null, FontWeights.Medium).Read();
        static FrameworkElement Foot(params UIElement?[] acts) => Fill(new Wrap { Gap = 8, Right = true }, acts).Pad(0, 4, 0, 0);
        void First() => box.Later(() => { if (!box.IsKeyboardFocusWithin) box.MoveFocus(new TraversalRequest(FocusNavigationDirection.First)); }, DispatcherPriority.Input);

        void Kinds()
        {
            s.Name(m.Words.S("title"));
            box.Child = Col(12, Text(m.Words.S("text"), 14.5, Skin.Second), Card([.. m.Kinds.Select(k => (UIElement)ListRow(k.S("label"), k.S("about"), null, click: () => { m.Pick(k.S("id")); _ = Look(m.Next); }).Called($"{k.S("label")}. {k.S("about")}").Id("kind:" + k.S("id")))]));
            First();
        }
        // While it is fetched, what helps in this moment is there already.
        async Task Look(Func<Task> read)
        {
            s.Name(m.Words["sent"].S("title"));
            var help = m.Kind?.Said("help");
            box.Child = Col(14, help is null ? null : Help(help), Loads());
            try { await read(); }
            catch (ApiError e) { box.Child = Col(14, help is null ? null : Help(help), OrgParts.Failed(e, () => _ = Look(read)), Foot(Btn("Back", Kind.Second, null, m.Back).Id("report-back"))); }
        }
        void Sees()
        {
            s.Name(m.Words["sent"].S("title"));
            var wrong = TrustParts.Wrong(m.Problem?.Saying, "report-wrong");
            var fields = new Dictionary<string, FrameworkElement>();
            UIElement Asked(J a)
            {
                var (id, label, had) = (a.S("id"), a.S("label"), m.Asks.GetValueOrDefault(a.S("id")));
                if (a.B("tick"))
                {
                    if (had is null) m.Asks[id] = false;
                    var (tick, line) = TrustParts.Ticked("ask-" + id, label, J.Null, null, had?.Flag == true, on => m.Asks[id] = on);
                    fields[id] = tick;
                    return line.Pad(-10, 0, -10, 0);
                }
                var b = a.B("long") ? TrustParts.Writes(label, "ask-" + id) : new Box { MaxLength = 4000 }.Called(label).Id("ask-" + id);
                b.Text = had?.Text ?? "";
                b.Changes(v => m.Asks[id] = (J?)v ?? J.Null);
                fields[id] = b;
                return Col(5, Small(label, Skin.Second), b);
            }
            var send = Btn(m.Words.S("send"), Kind.Primary).Id("report-send").Does(m.Send);
            var more = TrustParts.Writes(m.Over, "report-more");
            more.Text = m.More;
            more.Changes(v => { m.More = v; send.IsEnabled = m.Ready; });
            send.IsEnabled = m.Ready;
            FrameworkElement Line(J x)
            {
                var value = x.S("kind") == "time" && When.Exact(x.S("value")) is { } at ? at : x.S("value");
                return Col(2, Small(x.S("label")), new Selectable { Text = value, FontFamily = Skin.Font, FontSize = 14.5, Foreground = Skin.Ink, TextWrapping = TextWrapping.Wrap });
            }
            box.Child = Col(14, [m.Kind?.Said("help") is { } help ? Help(help) : null, Text(m.Look.Said("text") ?? m.Words["sent"].S("text"), 14.5, Skin.Second),
                Round(Col(11, [.. m.Look["sends"].Items.Select(Line)]), Skin.Muted, 13, new(14, 11, 14, 12)).Id("report-sends"),
                m.Look["can"].B("without") && m.Whole ? Btn(m.Words["sent"].S("without"), Kind.Second, null, () => _ = Look(() => m.With(false))).Left().Id("report-without") : null,
                .. (m.Kind?["asks"].Items ?? []).Select(Asked), Col(5, Small(m.Over, Skin.Second), more), wrong,
                Foot(Btn(m.Words.S("cancel"), Kind.Second, null, () => s.Close()).Id("report-cancel"), send)]);
            if (m.Problem is not null) wrong.Say(m.Problem.Saying);
            if (m.Missing is { } miss && fields.GetValueOrDefault(miss) is { } field) box.Later(() => { field.BringIntoView(); field.Focus(); }, DispatcherPriority.Input); else if (m.Problem is not null) box.Later(wrong.BringIntoView); else First();
        }
        void Thanks()
        {
            var (t, b) = (m.Said["thanks"], m.Said["block"]);
            s.Name(t.S("title"));
            box.Child = Col(14, Text(t.S("text"), 14.5, Skin.Second).Read(), m.Said.Said("help") is { } help ? Help(help) : null,
                Foot(!b.IsObject ? null : Btn(b.S("label"), Kind.Second, null, () => { s.Close(); Blocking.Ask(new Who(b.S("id"), b.S("name"))); }).Id("report-block"), Btn(t.S("button"), Kind.Primary, null, () => s.Close()).Id("report-done")));
            First();
        }
        void Draw()
        {
            switch (m.At)
            {
                case Reporting.Step.Opening: box.Child = m.Problem is { } e ? OrgParts.Failed(e, () => { box.Child = Loads(); _ = m.Open(); }) : Loads(); break;
                case Reporting.Step.Kind: Kinds(); break;
                case Reporting.Step.Sees: Sees(); break;
                case Reporting.Step.Thanks: Thanks(); break;
            }
        }
        s = Here.Shell.Sheet("Report", box, 480, () => m.Changed -= Draw);
        m.Changed += Draw;
        Draw();
        _ = m.Open();
    }
}
