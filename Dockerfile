FROM golang:1.25-alpine AS build
ARG VERSION=dev
WORKDIR /src
COPY go.mod ./
COPY cmd/ cmd/
RUN go vet ./... && go test ./...
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X main.version=${VERSION}" -o /out/ ./cmd/...

FROM gcr.io/distroless/static-debian12:nonroot
LABEL org.opencontainers.image.source="https://github.com/barisMarathon/barisMarathon-web" \
      org.opencontainers.image.description="Portfolio of Ahmet Barış Güzeltaş"
COPY --from=build /out/ /app/
USER 65532:65532
EXPOSE 8080
CMD ["/app/portfolio"]
