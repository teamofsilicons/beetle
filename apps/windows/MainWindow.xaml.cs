using System.Diagnostics;
using System.Net.Http;
using System.Windows;
using System.Windows.Controls;

namespace Beetle.Windows;

public partial class MainWindow : Window
{
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(10) };
    private readonly Uri _server;

    public MainWindow()
    {
        InitializeComponent();
        var raw = Environment.GetEnvironmentVariable("BEETLE_URL") ?? "https://beetle.teamofsilicons.com";
        _server = new Uri(raw.TrimEnd('/') + "/", UriKind.Absolute);
        Loaded += async (_, _) => await CheckServerAsync();
    }

    private async void CheckServer_Click(object sender, RoutedEventArgs e) => await CheckServerAsync();

    private async Task CheckServerAsync()
    {
        StatusText.Text = "Checking Beetle…";
        try
        {
            using var response = await _http.GetAsync(new Uri(_server, "api/me"));
            StatusText.Text = response.IsSuccessStatusCode ? "Connected" : $"HTTP {(int)response.StatusCode}";
        }
        catch
        {
            StatusText.Text = "Could not reach Beetle";
        }
    }

    private void Section_Click(object sender, RoutedEventArgs e)
    {
        var section = (sender as Button)?.Tag as string;
        ChatPanel.Visibility = section == "chat" ? Visibility.Visible : Visibility.Collapsed;
        SiliconsPanel.Visibility = section == "silicons" ? Visibility.Visible : Visibility.Collapsed;
        AccessPanel.Visibility = section == "access" ? Visibility.Visible : Visibility.Collapsed;
    }

    private void OpenWeb_Click(object sender, RoutedEventArgs e) => Process.Start(new ProcessStartInfo(_server.AbsoluteUri) { UseShellExecute = true });

    private void OpenPrivacy_Click(object sender, RoutedEventArgs e) => Process.Start(new ProcessStartInfo("ms-settings:privacy") { UseShellExecute = true });
}
