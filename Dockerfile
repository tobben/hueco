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
# Innehållspaketet (docs/CONTENT.md): ContentSeeder packar upp det och fyller en tom databas vid första uppstarten. Måste vara committat och
# får inte stå i .dockerignore.
COPY content/hueco-content-v1.tar.gz ./content/hueco-content-v1.tar.gz
ENV ASPNETCORE_URLS=http://+:8080 \
    Web__Directory=/app/web \
    Audio__Directory=/audio
# Kör som icke-privilegierad användare, inte root. Bilden har användaren "app" (uid i $APP_UID, 1654). Allt som läses ligger
# redan läsbart för alla efter COPY (/app är root-ägd och skrivskyddad för app, vilket är avsikten). Porten 8080 kräver inga
# särskilda rättigheter. Ljudvolymen (/audio, monteras skrivskyddad) måste vara läsbar för andra än ägaren på värden
# (till exempel chmod -R a+rX work/audio), eftersom uid 1654 inte äger filerna. API:t skriver inget till disk.
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet", "Cloze.Api.dll"]
