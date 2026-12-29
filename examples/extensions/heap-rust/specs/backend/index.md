# Rust Backend Guidelines

- Keep domain logic separate from I/O adapters and test it without network or filesystem access.
- Use `Result` with typed errors at module boundaries. Handle invalid user input without panicking.
- Prefer owning data in core types and borrowing at call boundaries.
- Document `unsafe`, invariants, and concurrency assumptions next to the code.
- Add a regression test for every bug fix and keep tests deterministic.
