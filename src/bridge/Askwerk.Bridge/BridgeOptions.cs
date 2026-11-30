// SPDX-License-Identifier: Apache-2.0
namespace Askwerk.Bridge;

/// <summary>The bridge's settings: bridge.json beside the program, then environment variables (Bridge__AskwerkUrl, …).</summary>
public sealed class BridgeOptions
{
    /// <summary>The section in the configuration.</summary>
    public const string Section = "Bridge";

    /// <summary>Askwerk's address, e.g. https://surveys.example.org.</summary>
    public Uri? AskwerkUrl { get; set; }

    /// <summary>Where the key from pairing is kept; only the bridge's own account should read it.</summary>
    public string KeyFile { get; set; } = "data/bridge.key";

    /// <summary>How often it asks Askwerk for new answers, in seconds; at least 10.</summary>
    public int PollSeconds { get; set; } = 30;

    /// <summary>The databases it writes to, by a name Askwerk shows.</summary>
    public Dictionary<string, ConnectionOptions> Connections { get; set; } = [];

    /// <summary>The folders it writes files into, by a name Askwerk shows: a path here, or one on an SFTP server.</summary>
    public Dictionary<string, FolderOptions> Folders { get; set; } = [];

    /// <summary>Whether custom SQL steps may run here; off unless switched on at the bridge.</summary>
    public bool AllowCustomSql { get; set; }
}

/// <summary>One database.</summary>
public sealed class ConnectionOptions
{
    /// <summary>sqlserver, postgresql or mysql (also for MariaDB).</summary>
    public string Provider { get; set; } = "";

    /// <summary>The connection string, with the password; it never leaves the bridge.</summary>
    public string ConnectionString { get; set; } = "";
}

/// <summary>A folder for files: a local or network path, or a path on an SFTP server when Host is set.</summary>
public sealed class FolderOptions
{
    /// <summary>The folder, e.g. \\fileserver\surveys or /upload/answers.</summary>
    public string Path { get; set; } = "";

    /// <summary>The SFTP server; empty for a folder the bridge reaches itself.</summary>
    public string? Host { get; set; }

    /// <summary>The SFTP port.</summary>
    public int Port { get; set; } = 22;

    /// <summary>The SFTP user.</summary>
    public string? User { get; set; }

    /// <summary>The SFTP password; it never leaves the bridge.</summary>
    public string? Password { get; set; }

    /// <summary>A private key file for SFTP instead of the password.</summary>
    public string? PrivateKeyFile { get; set; }
}
