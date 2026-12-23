# Changelog

All notable changes to this project are documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

Version numbers before 1.0.0 were assigned retroactively when the project was put under version control. Those versions were never tagged.

## [1.0.0] - 2026-12-23

First public release. The Worker code is the code that was already running, written on 2026-12-13.

### Added

- Policies built entirely from six required variables: `APEX_MX`, `APEX_MODE`, `APEX_MAX_AGE`, `SUBDOMAIN_MX`, `SUBDOMAIN_MODE` and `SUBDOMAIN_MAX_AGE`.
- `500` response when a required variable is missing or invalid.
- `wrangler.jsonc` with `workers_dev`, `preview_urls` off and `keep_vars` on, and no routes or variable values.
- Unit tests, a lint script and `.editorconfig`.
- README and this changelog.

### Changed

- Indentation converted from two spaces to tabs. No code change.

## [0.4.0] - 2026-12-13

Draft. No sign that it was deployed.

- No domain names in the code. Apex and subdomain told apart by counting labels.
- MX hosts still fixed in the code. Only the mode configurable by variable.

## [0.3.0] - 2026-12-13

Draft. No sign that it was deployed.

- Several zones in one script.
- GET/HEAD check with `405` for other methods.

## [0.2.0] - 2026-12-12

Draft.

- Fixed policy table per host name, with a separate policy for an alias subdomain.
- A version with this behaviour was live that evening. Whether it was exactly this code is unknown.

## [0.1.0] - 2026-11-25

- First known version in use, by 2026-11-25: one `enforce` policy with `max_age: 604800`.
- Code not preserved. Details unknown.
