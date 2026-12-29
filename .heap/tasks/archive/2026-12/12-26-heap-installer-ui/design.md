# Design
The existing direct stdout prompt leaves readline's default prompt active. Give readline ownership of terminal prompt rendering. Keep the async line queue for pipes. Isolate presentation in the installer, avoid terminal width assumptions, keep paths and defaults legible, and avoid extra dependencies.
