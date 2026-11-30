// SPDX-License-Identifier: Apache-2.0
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;

namespace Askwerk.Bridge;

// The bridge (W50, AWK-106). Settings: bridge.json beside the program, then environment variables
// (Bridge__AskwerkUrl, Bridge__Connections__crm__Provider, …). In Docker or as a Windows service.
/// <summary>Starts the bridge (its own class, so it never clashes with another program's Program).</summary>
internal static class BridgeProgram
{
    /// <summary>Runs until stopped.</summary>
    /// <param name="args">Command line; settings may be given as --Bridge:AskwerkUrl=….</param>
    /// <returns>A task.</returns>
    public static async Task Main(string[] args)
    {
        var builder = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings { Args = args, ContentRootPath = AppContext.BaseDirectory });
        builder.Configuration.Sources.Insert(0, new Microsoft.Extensions.Configuration.Json.JsonConfigurationSource { Path = "bridge.json", Optional = true, ReloadOnChange = false });
        builder.Services.AddWindowsService(service => service.ServiceName = "Askwerk Bridge");
        builder.Services.AddOptions<BridgeOptions>().Bind(builder.Configuration.GetSection(BridgeOptions.Section))
            .Validate(options => options.AskwerkUrl is { IsAbsoluteUri: true }, "Bridge:AskwerkUrl must be Askwerk's address, e.g. https://surveys.example.org.")
            .Validate(options => options.Connections.Values.All(connection => Database.Providers.Contains(connection.Provider.Trim().ToLowerInvariant()) || connection.Provider is "postgres" or "mariadb"), "Each connection's Provider is sqlserver, postgresql or mysql.")
            .ValidateOnStart();
        builder.Services.AddSingleton(services =>
        {
            var url = services.GetRequiredService<IOptions<BridgeOptions>>().Value.AskwerkUrl!;

            return new AskwerkClient(new HttpClient { BaseAddress = new Uri(url.ToString().TrimEnd('/') + "/"), Timeout = TimeSpan.FromSeconds(60) });
        });
        builder.Services.AddSingleton(services => services.GetRequiredService<IOptions<BridgeOptions>>().Value);
        builder.Services.AddSingleton<BridgeEngine>();
        builder.Services.AddHostedService<BridgeWorker>();

        await builder.Build().RunAsync();
    }
}
