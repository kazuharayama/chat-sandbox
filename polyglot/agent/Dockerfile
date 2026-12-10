FROM golang:1.23-alpine AS build
WORKDIR /src
COPY go.mod main.go ./
RUN CGO_ENABLED=0 go build -trimpath -o /agent .
FROM alpine:3.21
RUN apk add --no-cache ca-certificates
COPY --from=build /agent /agent
USER 65534:65534
EXPOSE 8080
ENTRYPOINT ["/agent"]
