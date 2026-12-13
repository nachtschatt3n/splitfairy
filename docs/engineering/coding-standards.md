# Implementation conventions

Use strict TypeScript and existing ESM imports. Keep pure calculations in packages/domain. Parse incoming data on the server. Keep UI formatting at the display boundary. Use integer cents, stable mutation IDs and explicit expected versions. Add a migration fixture for persisted shape changes. Keep changes scoped to the feature.
