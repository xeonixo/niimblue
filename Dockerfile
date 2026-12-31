FROM --platform=$BUILDPLATFORM node:25-alpine AS web

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci

COPY . .

# Default timezone for new date/time objects (Vite inlines build-time env vars)
ARG VITE_DEFAULT_TIMEZONE
RUN export VITE_DEFAULT_TIMEZONE="${VITE_DEFAULT_TIMEZONE}" && npm run sv-check && npm run build-server

FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS server

ARG TARGETOS TARGETARCH

WORKDIR /src

COPY server/ .

RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /niimblue-server . \
 && mkdir /data

FROM scratch

COPY --from=server /niimblue-server /niimblue-server
COPY --from=web /app/dist /dist
COPY --from=server --chown=65532:65532 /data /data

ENV HOST=0.0.0.0 PORT=8080 DATA_DIR=/data STATIC_DIR=/dist

USER 65532:65532

VOLUME /data

EXPOSE 8080

CMD ["/niimblue-server"]
