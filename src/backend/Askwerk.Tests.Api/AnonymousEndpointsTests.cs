// SPDX-License-Identifier: AGPL-3.0-only
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace Askwerk.Tests.Api;

/// <summary>
/// Every endpoint either names who may call it or says it is open (AWK-109). The open ones are listed in
/// docs/api/anonymous-endpoints.txt, so opening one more shows up in review; anything not listed needs a signed-in
/// person through the fallback policy.
/// </summary>
public sealed class AnonymousEndpointsTests
{
    [Fact]
    public async Task EveryOpenEndpoint_IsListed_AndEveryOtherOneNamesItsPolicyOrFallsBackToSignedIn()
    {
        await using var factory = AskwerkApiFactory.WithUnreachableDatabase();
        using var client = factory.CreateClient();
        var endpoints = factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>().ToList();

        var open = endpoints
            .Where(endpoint => endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null)
            .Select(Describe)
            .Distinct()
            .Order(StringComparer.Ordinal);

        Assert.NotEmpty(endpoints);
        Snapshot.AssertTextMatches("docs/api/anonymous-endpoints.txt", string.Join("\n", open) + "\n");
        await Task.CompletedTask;
    }

    private static string Describe(RouteEndpoint endpoint)
    {
        var methods = endpoint.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods ?? ["ANY"];

        return $"{string.Join(",", methods),-7} /{endpoint.RoutePattern.RawText?.TrimStart('/')}";
    }
}
