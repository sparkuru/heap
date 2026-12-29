# Server Backend Rules

- Keep request handling thin and move domain decisions into testable modules.
- Validate input at the boundary and return stable errors without exposing secrets.
- Add focused tests for changed behavior and keep them independent of the network.
