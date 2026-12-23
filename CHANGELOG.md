# Changelog

All notable changes to this project are documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

Earlier iterations are numbered retroactively as drafts. They were never tagged.

## [1.0.2] - 2026-12-23

### Fixed

- `APEX_MAX_AGE` and `SUBDOMAIN_MAX_AGE` above `31557600` are invalid configuration and return `500`. `31557600` itself is valid. `0` is still rejected.

## [1.0.1] - 2026-12-23

### Added

- `observability` settings in `wrangler.jsonc`: logs, traces and Issues.

## [1.0.0] - 2026-12-23

First public release. The Worker code is the code that was already running, written on 2026-12-13.

### Added

- Policies built entirely from six required variables: `APEX_MX`, `APEX_MODE`, `APEX_MAX_AGE`, `SUBDOMAIN_MX`, `SUBDOMAIN_MODE` and `SUBDOMAIN_MAX_AGE`.
- `500` response when a required variable is missing or invalid.
- `wrangler.jsonc` with `workers_dev` and `preview_urls` off and `keep_vars` on, and no routes or variable values.
- Unit tests, a lint script and `.editorconfig`.
- README and this changelog.

### Changed

- Indentation converted from two spaces to tabs. No code change.

## [Draft 4] - 2026-12-13

No sign that it was deployed.

- No domain names in the code. Apex and subdomain told apart by counting labels.
- MX hosts still fixed in the code. Only the mode configurable by variable.

## [Draft 3] - 2026-12-13

No sign that it was deployed.

- Several zones in one script.
- GET/HEAD check with `405` for other methods.

## [Draft 2] - 2026-12-12

- Fixed policy table per host name, with a separate policy for an alias subdomain.
- A version with this behaviour was live that evening. Whether it was exactly this code is unknown.

## [Draft 1] - 2026-11-25

- First known version in use, by 2026-11-25: one `enforce` policy with `max_age: 604800`.
- Code not preserved. Details unknown.
