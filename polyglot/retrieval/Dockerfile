FROM rust:1-bookworm AS build
WORKDIR /src
COPY Cargo.toml .
COPY src ./src
RUN cargo build --release
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/target/release/retrieval /usr/local/bin/retrieval
USER 65534:65534
EXPOSE 8080
ENTRYPOINT ["retrieval"]
