# SPDX-License-Identifier: Apache-2.0
# The Askwerk bridge (AWK-106). Build from the repository root:
#   docker build -f src/bridge/Dockerfile -t askwerk-bridge .
# Run with the settings as environment variables and a volume for the key:
#   docker run -d --name askwerk-bridge -v askwerk-bridge:/app/data \
#     -e Bridge__AskwerkUrl=https://surveys.example.org \
#     -e Bridge__Connections__crm__Provider=sqlserver \
#     -e "Bridge__Connections__crm__ConnectionString=Server=crm-db;Database=Crm;User Id=askwerk_bridge;Password=…" \
#     askwerk-bridge
# The pairing code shows in the log: docker logs askwerk-bridge
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG TARGETARCH
ARG ASKWERK_VERSION=0.0.0
WORKDIR /src
COPY .editorconfig global.json /
COPY src/Directory.Build.props src/Directory.Packages.props ./
COPY src/bridge/Askwerk.Bridge.Recipes bridge/Askwerk.Bridge.Recipes
COPY src/bridge/Askwerk.Bridge bridge/Askwerk.Bridge
RUN --mount=type=cache,id=askwerk-nuget,target=/root/.nuget/packages \
    rid=$([ "$TARGETARCH" = "arm64" ] && echo linux-arm64 || echo linux-x64) \
    && dotnet publish bridge/Askwerk.Bridge -c Release -r "$rid" --self-contained false -p:ASKWERK_VERSION=$ASKWERK_VERSION -o /out \
    && mkdir -p /out/data

FROM mcr.microsoft.com/dotnet/runtime:10.0-noble-chiseled
WORKDIR /app
COPY --from=build /out .
COPY --from=build --chown=$APP_UID:$APP_UID /out/data /app/data
USER $APP_UID
VOLUME /app/data
ENTRYPOINT ["/app/askwerk-bridge"]
