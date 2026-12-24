# Beetle for Windows

This is Beetle's native WPF desktop client. It keeps system access off by default and sends the
user to Windows privacy settings before a silicon can use local capabilities.

Build on Windows with the .NET 8 SDK.

```powershell
dotnet build Beetle.Windows.csproj
dotnet run --project Beetle.Windows.csproj
```

Set `BEETLE_URL` for a local server. The default is the production Beetle host.
