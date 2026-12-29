# Rust API Guidelines

- Validate input at the edge and return typed errors. Avoid `unwrap` and `expect` in request paths.
- Map domain errors to stable HTTP or gRPC status codes and redact internal details.
- Keep handlers thin: parse, authorize, call the domain layer, then serialize.
- Make async handlers cancellation-safe and never hold locks across `.await`.
- Add request-level tests for success, invalid input, and dependency failure.
