// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Application.Email;

namespace Askwerk.Api.App.Diagnostics;

/// <summary>Counts every email as sent or failed for Diagnostics (AWK-119), then sends it with the real sender.</summary>
/// <param name="inner">The sender that talks to the mail server.</param>
/// <param name="metrics">Askwerk's meters.</param>
public sealed class CountedEmailSender(IEmailSender inner, AskwerkMetrics metrics) : IEmailSender
{
    /// <inheritdoc />
    public async Task SendAsync(SmtpSettings smtp, EmailMessage message, CancellationToken cancellationToken)
    {
        try
        {
            await inner.SendAsync(smtp, message, cancellationToken);
            metrics.Email(sent: true);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            metrics.Email(sent: false);
            throw;
        }
    }
}
