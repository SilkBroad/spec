# Changing the protocol

1. Open an issue describing the change and whether it is MAJOR, MINOR or PATCH (see README).
2. Change the spec text, add or update vectors (`node vectors/generate.mjs`), and add a CHANGELOG line.
3. A MINOR or MAJOR change is merged here before the reference node implements it; the node then pins the new tag.
4. Keep the core generic: a new service is a new service ID, not a protocol change.
