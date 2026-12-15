// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.App.Backups;

namespace Askwerk.Tests.Api;

/// <summary>Stands in for stopping the process after a restore (AWK-108): only counts the restarts.</summary>
internal sealed class FakeRestarter : IAskwerkRestarter
{
    private int _restarts;

    public int Restarts => _restarts;

    public void Restart() => Interlocked.Increment(ref _restarts);
}
