// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.IO.Compression;
using System.Security;
using System.Text;
using System.Xml.Linq;
using Renci.SshNet;

namespace Askwerk.Bridge;

/// <summary>
/// Writes the rows of the Write a file steps (W51, AWK-107): each file is opened by its name and rows are added at its
/// end, so a file per day grows through the day. CSV (UTF-8, semicolons, a header) or Excel; into a folder the bridge
/// reaches, or onto an SFTP server.
/// </summary>
public static class FileWriter
{
    /// <summary>Adds rows to a file, with a header when the file is new.</summary>
    /// <param name="folder">The folder.</param>
    /// <param name="fileName">The file's name; no folders in it.</param>
    /// <param name="format">csv or xlsx.</param>
    /// <param name="columns">The header.</param>
    /// <param name="rows">The rows, as text.</param>
    /// <param name="cancellationToken">Cancels.</param>
    /// <returns>A task.</returns>
    public static async Task AppendAsync(FolderOptions folder, string fileName, string format, IReadOnlyList<string> columns, IReadOnlyList<IReadOnlyList<string?>> rows, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(folder);
        ArgumentNullException.ThrowIfNull(rows);
        var name = Safe(fileName);
        var existing = await ReadAsync(folder, name, cancellationToken);
        byte[] content;

        if (format == "xlsx")
        {
            var all = existing is null ? [(IReadOnlyList<string?>)[.. columns]] : Xlsx.Read(existing);
            all.AddRange(rows);
            content = Xlsx.Write(all);
        }
        else
        {
            var builder = new StringBuilder();

            if (existing is null || existing.Length == 0)
            {
                builder.Append('﻿').Append(Csv.Line(columns));
            }

            foreach (var row in rows)
            {
                builder.Append(Csv.Line(row));
            }

            content = existing is null ? Encoding.UTF8.GetBytes(builder.ToString()) : [.. existing, .. Encoding.UTF8.GetBytes(builder.ToString())];
        }

        await WriteAsync(folder, name, content, cancellationToken);
    }

    /// <summary>Whether the folder can be reached, for the report.</summary>
    /// <param name="folder">The folder.</param>
    /// <returns>Null when it can; else why not.</returns>
    public static string? Reach(FolderOptions folder)
    {
        ArgumentNullException.ThrowIfNull(folder);

        try
        {
            if (string.IsNullOrWhiteSpace(folder.Host))
            {
                return Directory.Exists(folder.Path) ? null : $"The folder {folder.Path} does not exist.";
            }

            using var client = Sftp(folder);
            client.Connect();

            return client.Exists(folder.Path) ? null : $"The folder {folder.Path} does not exist on {folder.Host}.";
        }
        catch (Exception failure) when (failure is IOException or UnauthorizedAccessException or Renci.SshNet.Common.SshException or System.Net.Sockets.SocketException or SecurityException)
        {
            return failure.Message;
        }
    }

    // A file name only: no folders, nothing to climb out with.
    private static string Safe(string fileName)
    {
        var name = Path.GetFileName(fileName.Replace('\\', '/').Split('/')[^1]);

        foreach (var invalid in Path.GetInvalidFileNameChars().Concat([':', '*', '?', '"', '<', '>', '|']))
        {
            name = name.Replace(invalid, '-');
        }

        return string.IsNullOrWhiteSpace(name) || name is "." or ".." ? "answers.csv" : name;
    }

    private static async Task<byte[]?> ReadAsync(FolderOptions folder, string name, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(folder.Host))
        {
            var path = Path.Combine(folder.Path, name);

            return File.Exists(path) ? await File.ReadAllBytesAsync(path, cancellationToken) : null;
        }

        using var client = Sftp(folder);
        await client.ConnectAsync(cancellationToken);
        var remote = Remote(folder, name);

        if (!client.Exists(remote))
        {
            return null;
        }

        using var stream = new MemoryStream();
        client.DownloadFile(remote, stream);

        return stream.ToArray();
    }

    private static async Task WriteAsync(FolderOptions folder, string name, byte[] content, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(folder.Host))
        {
            // Written beside, then moved in: a reader never sees half a file.
            var path = Path.Combine(folder.Path, name);
            var part = path + ".part";
            await File.WriteAllBytesAsync(part, content, cancellationToken);
            File.Move(part, path, overwrite: true);

            return;
        }

        using var client = Sftp(folder);
        await client.ConnectAsync(cancellationToken);
        using var stream = new MemoryStream(content);
        client.UploadFile(stream, Remote(folder, name), canOverride: true);
    }

    private static string Remote(FolderOptions folder, string name) => folder.Path.TrimEnd('/') + "/" + name;

    private static SftpClient Sftp(FolderOptions folder)
    {
        var methods = new List<AuthenticationMethod>();

        if (!string.IsNullOrWhiteSpace(folder.PrivateKeyFile))
        {
            methods.Add(new PrivateKeyAuthenticationMethod(folder.User ?? "", new PrivateKeyFile(folder.PrivateKeyFile)));
        }

        if (!string.IsNullOrEmpty(folder.Password))
        {
            methods.Add(new PasswordAuthenticationMethod(folder.User ?? "", folder.Password));
        }

        return new SftpClient(new ConnectionInfo(folder.Host!, folder.Port, folder.User ?? "", [.. methods]) { Timeout = TimeSpan.FromSeconds(30) });
    }
}

/// <summary>CSV lines: semicolons, as spreadsheets in German-speaking countries open them; quoted when needed.</summary>
public static class Csv
{
    /// <summary>One line with its line break.</summary>
    /// <param name="values">The values.</param>
    /// <returns>The line.</returns>
    public static string Line(IEnumerable<string?> values) => string.Join(';', values.Select(Quote)) + "\r\n";

    private static string Quote(string? value) =>
        value is null ? "" : value.IndexOfAny([';', '"', '\r', '\n']) >= 0 ? "\"" + value.Replace("\"", "\"\"", StringComparison.Ordinal) + "\"" : value;
}

/// <summary>
/// A plain Excel workbook with one sheet of texts (inline strings), written without a library; it reads back only what
/// it wrote, so a file can grow.
/// </summary>
public static class Xlsx
{
    private static readonly XNamespace Main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

    /// <summary>A workbook with these rows.</summary>
    /// <param name="rows">The rows; the first is the header.</param>
    /// <returns>The file.</returns>
    public static byte[] Write(IReadOnlyList<IReadOnlyList<string?>> rows)
    {
        ArgumentNullException.ThrowIfNull(rows);
        var sheet = new XElement(
            Main + "worksheet",
            new XElement(Main + "sheetData", rows.Select((row, r) => new XElement(
                Main + "row",
                new XAttribute("r", r + 1),
                row.Select((value, c) => value is null ? null : new XElement(
                    Main + "c",
                    new XAttribute("r", Cell(c, r)),
                    new XAttribute("t", "inlineStr"),
                    new XElement(Main + "is", new XElement(Main + "t", new XAttribute(XNamespace.Xml + "space", "preserve"), Clean(value)))))))));

        using var stream = new MemoryStream();

        using (var zip = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            Add(zip, "[Content_Types].xml", """<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>""");
            Add(zip, "_rels/.rels", """<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>""");
            Add(zip, "xl/workbook.xml", """<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Answers" sheetId="1" r:id="rId1"/></sheets></workbook>""");
            Add(zip, "xl/_rels/workbook.xml.rels", """<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>""");
            Add(zip, "xl/worksheets/sheet1.xml", new XDocument(new XDeclaration("1.0", "UTF-8", null), sheet).Declaration + sheet.ToString(SaveOptions.DisableFormatting));
        }

        return stream.ToArray();
    }

    /// <summary>The rows of a workbook this class wrote.</summary>
    /// <param name="file">The file.</param>
    /// <returns>The rows, the header first.</returns>
    public static List<IReadOnlyList<string?>> Read(byte[] file)
    {
        using var zip = new ZipArchive(new MemoryStream(file), ZipArchiveMode.Read);
        using var sheet = zip.GetEntry("xl/worksheets/sheet1.xml")?.Open() ?? throw new InvalidDataException("The Excel file has no first sheet.");
        var document = XDocument.Load(sheet);
        var rows = new List<IReadOnlyList<string?>>();

        foreach (var row in document.Descendants(Main + "row"))
        {
            var values = new List<string?>();

            foreach (var cell in row.Elements(Main + "c"))
            {
                var column = Column((string?)cell.Attribute("r") ?? "");

                while (values.Count < column)
                {
                    values.Add(null);
                }

                values.Add(string.Concat(cell.Descendants(Main + "t").Select(text => text.Value)));
            }

            rows.Add(values);
        }

        return rows;
    }

    private static void Add(ZipArchive zip, string name, string content)
    {
        using var writer = new StreamWriter(zip.CreateEntry(name, CompressionLevel.Optimal).Open(), new UTF8Encoding(false));
        writer.Write(content);
    }

    private static string Cell(int column, int row)
    {
        var name = "";

        for (var number = column + 1; number > 0; number = (number - 1) / 26)
        {
            name = (char)('A' + ((number - 1) % 26)) + name;
        }

        return name + (row + 1).ToString(CultureInfo.InvariantCulture);
    }

    private static int Column(string reference)
    {
        var number = 0;

        foreach (var letter in reference.TakeWhile(char.IsAsciiLetterUpper))
        {
            number = (number * 26) + (letter - 'A' + 1);
        }

        return Math.Max(0, number - 1);
    }

    // XML cannot hold control characters.
    private static string Clean(string value) => new([.. value.Where(character => character is '\t' or '\n' or '\r' || !char.IsControl(character))]);
}
