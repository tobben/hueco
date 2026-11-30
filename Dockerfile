# PWA + API i en container. Bygg: docker build -t hueco .
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY src/ src/
RUN dotnet publish src/Cloze.Api/Cloze.Api.csproj -c Release -o /out

# Debianbaserad runtime-bild: innehåller tzdata, som dygnsgränserna (Europe/Stockholm) behöver.
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=api /out ./
COPY --from=web /web/dist ./web
ENV ASPNETCORE_URLS=http://+:8080 \
    Web__Directory=/app/web \
    Audio__Directory=/audio
EXPOSE 8080
ENTRYPOINT ["dotnet", "Cloze.Api.dll"]
