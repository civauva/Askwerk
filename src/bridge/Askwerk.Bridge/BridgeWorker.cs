// SPDX-License-Identifier: Apache-2.0
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Askwerk.Bridge;

/// <summary>
/// Pairs once (shows a code, waits until it is typed into Askwerk, keeps the key), then runs a round every few seconds.
/// When Askwerk refuses the key (the bridge was removed there), it forgets the key and pairs again.
/// </summary>
/// <param name="askwerk">The client.</param>
/// <param name="options">The settings.</param>
/// <param name="engine">One round.</param>
/// <param name="logger">The log.</param>
public sealed partial class BridgeWorker(AskwerkClient askwerk, IOptions<BridgeOptions> options, BridgeEngine engine, ILogger<BridgeWorker> logger) : BackgroundService
{
    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var settings = options.Value;
        LogStarting(AskwerkClient.Version, settings.AskwerkUrl, settings.Connections.Keys);

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                askwerk.UseKey(await KeyAsync(settings, stoppingToken));
                await engine.ReportAsync(stoppingToken);

                while (!stoppingToken.IsCancellationRequested)
                {
                    await engine.RunOnceAsync(stoppingToken);
                    await Task.Delay(TimeSpan.FromSeconds(Math.Max(10, settings.PollSeconds)), stoppingToken);
                }
            }
            catch (AskwerkException refused) when (refused.Status == System.Net.HttpStatusCode.Unauthorized)
            {
                LogKeyRefused();
                File.Delete(settings.KeyFile);
            }
            catch (Exception failure) when (failure is not OperationCanceledException)
            {
                LogRoundFailed(failure.Message);
                await Task.Delay(TimeSpan.FromSeconds(Math.Max(10, settings.PollSeconds)), stoppingToken);
            }
        }
    }

    private async Task<string> KeyAsync(BridgeOptions settings, CancellationToken cancellationToken)
    {
        if (File.Exists(settings.KeyFile) && (await File.ReadAllTextAsync(settings.KeyFile, cancellationToken)).Trim() is { Length: > 0 } stored)
        {
            return stored;
        }

        while (true)
        {
            var pairing = await askwerk.StartPairingAsync(cancellationToken);
            LogPairing(pairing.Code, pairing.ExpiresAt.ToLocalTime());

            try
            {
                while (true)
                {
                    await Task.Delay(TimeSpan.FromSeconds(3), cancellationToken);

                    if (await askwerk.FetchKeyAsync(pairing.Secret, cancellationToken) is { } paired)
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(settings.KeyFile))!);
                        await File.WriteAllTextAsync(settings.KeyFile, paired.Key, cancellationToken);

                        if (!OperatingSystem.IsWindows())
                        {
                            File.SetUnixFileMode(settings.KeyFile, UnixFileMode.UserRead | UnixFileMode.UserWrite);
                        }

                        LogPaired(paired.BridgeId);

                        return paired.Key;
                    }
                }
            }
            catch (PairingExpiredException)
            {
                LogPairingExpired();
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Askwerk bridge {Version} for {Url}; connections: {Connections}")]
    private partial void LogStarting(string version, Uri? url, IEnumerable<string> connections);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Pair this bridge: in Askwerk, open Connections → Bridges → Pair a bridge and type the code {Code} (valid until {ExpiresAt:t}).")]
    private partial void LogPairing(string code, DateTimeOffset expiresAt);

    [LoggerMessage(Level = LogLevel.Information, Message = "The code ran out; here is a new one.")]
    private partial void LogPairingExpired();

    [LoggerMessage(Level = LogLevel.Information, Message = "Paired as bridge {BridgeId}.")]
    private partial void LogPaired(Guid bridgeId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Askwerk refused the key (the bridge was removed there); pairing again.")]
    private partial void LogKeyRefused();

    [LoggerMessage(Level = LogLevel.Warning, Message = "A round failed, trying again shortly: {Error}")]
    private partial void LogRoundFailed(string error);
}
