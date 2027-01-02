namespace Beetle.App.Views;

/// <summary>A stand-in, so that this branch runs alone: thread 10's file of this name takes its place whole.</summary>
public sealed class UpdatesPart : Page_
{
    public UpdatesPart() : base("Updates and apps", 680)
    {
        void Draw()
        {
            var u = Here.Updates;
            Body.Child = Card(ListRow($"Beetle {Here.Version}", u.Ready is { } r ? $"Beetle {r.Name} is ready, above." : null, "arrow-circle-down", null, u.Ready is not null ? null : Btn("Look for updates").Does(async () => { await u.Look(true); if (u.Ready is null) Say.Line(u.Problem ?? "This is the newest one."); })));
        }
        While(() => Here.Updates.Changed += Draw, () => Here.Updates.Changed -= Draw);
        Draw();
    }
}
