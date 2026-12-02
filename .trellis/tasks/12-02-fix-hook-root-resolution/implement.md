# Execution plan

1. Trace command registration, root lookup, payload cwd and uninstall recognition.
2. Reproduce #667 and #635 in initialized temporary layouts.
3. Select and document root precedence and fallback behavior.
4. Implement launcher and shared resolver with generated/dogfood parity and existing session isolation.
5. Run hook/configurator/polyrepo/uninstall regressions and a real-agent smoke test where available.
