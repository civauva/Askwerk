// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Application.Email;

/// <summary>How Askwerk reaches its SMTP server (setup step 4, later Settings). Optional: without it, email features are off.</summary>
/// <param name="Host">SMTP host.</param>
/// <param name="Port">Port, usually 587 (STARTTLS) or 465.</param>
/// <param name="UserName">Login, if the server needs one.</param>
/// <param name="Password">Password, if the server needs one; encrypted at rest.</param>
/// <param name="Sender">From address, e.g. <c>Acme Surveys &lt;surveys@acme.at&gt;</c>.</param>
/// <param name="SenderName">The installation's name (AWK-100): the From name when the address has none, and the name system emails go under.</param>
/// <param name="Plain">Send without STARTTLS (AWK-102); otherwise a server that does not offer it is refused.</param>
public sealed record SmtpSettings(string Host, int Port, string? UserName, string? Password, string Sender, string? SenderName = null, bool Plain = false);

/// <summary>One email: plain text, and optionally an HTML part that mail clients show instead (AWK-17).</summary>
/// <param name="To">Recipient address.</param>
/// <param name="Subject">Subject.</param>
/// <param name="Body">Plain-text body.</param>
/// <param name="Html">HTML body, if any.</param>
/// <param name="Attachments">Files attached, e.g. a file delivery's (W49, AWK-105).</param>
public sealed record EmailMessage(string To, string Subject, string Body, string? Html = null, IReadOnlyList<EmailAttachment>? Attachments = null);

/// <summary>A file attached to an email (W49, AWK-105).</summary>
/// <param name="FileName">The file's name.</param>
/// <param name="ContentType">Its media type.</param>
/// <param name="Content">Its bytes.</param>
public sealed record EmailAttachment(string FileName, string ContentType, byte[] Content);

/// <summary>Sends email through an SMTP server; the edge that tests replace with a recording fake.</summary>
public interface IEmailSender
{
    /// <summary>Sends one message.</summary>
    /// <param name="smtp">The server to use.</param>
    /// <param name="message">The message.</param>
    /// <param name="cancellationToken">Cancels sending.</param>
    /// <returns>A task that completes when the server accepted the message.</returns>
    Task SendAsync(SmtpSettings smtp, EmailMessage message, CancellationToken cancellationToken);
}

/// <summary>The mail server refused the recipient (AWK-7, bounces): the address is not tried again.</summary>
/// <param name="message">What the server said.</param>
public sealed class EmailRejectedException(string message) : Exception(message);
