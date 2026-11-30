// SPDX-License-Identifier: AGPL-3.0-only
using System.Text;
using Askwerk.Application.Deliveries;
using Askwerk.Infrastructure.Deliveries;
using DotNet.Testcontainers.Builders;
using DotNet.Testcontainers.Containers;

namespace Askwerk.Tests.Integration;

/// <summary>
/// File deliveries (W49, AWK-105) against a real SFTP server (OpenSSH in a container): upload, list, download, move,
/// the host key pinned on the first connection, a changed key and a wrong password refused.
/// </summary>
public sealed class SftpServerTests : IAsyncLifetime
{
    private readonly IContainer server = new ContainerBuilder("atmoz/sftp:alpine")
        .WithCommand("askwerk:s3cret:::inbox")
        .WithPortBinding(22, assignRandomHostPort: true)
        .WithWaitStrategy(Wait.ForUnixContainer().UntilInternalTcpPortIsAvailable(22))
        .Build();

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    /// <inheritdoc />
    public async ValueTask InitializeAsync() => await server.StartAsync(Cancel);

    /// <inheritdoc />
    public async ValueTask DisposeAsync() => await server.DisposeAsync();

    private SftpPlace Place(string? hostKey = null, string secret = "s3cret") =>
        new(server.Hostname, server.GetMappedPublicPort(22), "askwerk", secret, "/inbox", hostKey);

    [Fact]
    public async Task UploadListDownloadMove_WithTheKeyPinnedOnTheFirstConnection()
    {
        var sftp = new SshNetSftpTransfer();

        // The server may need a moment after the port opens.
        var key = await Retry(() => sftp.UploadAsync(Place(), "answers.csv", new MemoryStream(Encoding.UTF8.GetBytes("a,b\n1,2\n")), Cancel));
        var (files, listedKey) = await sftp.ListAsync(Place(key), Cancel);
        var content = await sftp.DownloadAsync(Place(key), "answers.csv", Cancel);
        await sftp.MoveAsync(Place(key), "answers.csv", "done", Cancel);
        var (after, _) = await sftp.ListAsync(Place(key), Cancel);
        var changed = await Assert.ThrowsAsync<SftpTransferException>(() => sftp.ListAsync(Place("SHA256-not-this-server"), Cancel));
        var wrongPassword = await Assert.ThrowsAsync<SftpTransferException>(() => sftp.ListAsync(Place(key, "wrong"), Cancel));
        var escape = await Assert.ThrowsAsync<SftpTransferException>(() => sftp.DownloadAsync(Place(key), "../done/answers.csv", Cancel));

        Assert.False(string.IsNullOrEmpty(key));
        Assert.Equal(key, listedKey);
        Assert.Equal("answers.csv", Assert.Single(files).Name);
        Assert.Equal("a,b\n1,2\n", Encoding.UTF8.GetString(content));
        Assert.Empty(after);
        Assert.Equal("host-key-changed", changed.Code);
        Assert.Equal("sign-in-failed", wrongPassword.Code);

        // A name is only ever a name: "../done/answers.csv" reads "answers.csv" in the folder itself, which is gone.
        Assert.Equal("folder-missing", escape.Code);
    }

    [Fact]
    public async Task AnUploadToNoServer_FailsAsUnreachable_NotAsSomethingWrapped()
    {
        // A closed port refuses at once; the error must be the transfer's own, so a delivery can say what happened.
        var refused = await Assert.ThrowsAsync<SftpTransferException>(() => new SshNetSftpTransfer().UploadAsync(new SftpPlace("127.0.0.1", 1, "askwerk", "s3cret", "/inbox", null), "a.csv", new MemoryStream([1]), Cancel));

        Assert.Equal("host-unreachable", refused.Code);
    }

    private static async Task<T> Retry<T>(Func<Task<T>> call)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                return await call();
            }
            catch (SftpTransferException) when (attempt < 10)
            {
                await Task.Delay(500, Cancel);
            }
        }
    }
}
