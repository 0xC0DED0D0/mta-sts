# Changelog

All notable changes to this project are documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

Earlier iterations are numbered retroactively as drafts. They were never tagged.

## [2.1.2] - 2026-12-25

### Changed

- README: the section "Upgrading from 1.x" was removed. The same information remains in the 2.0.0 changelog entry.
- README: a Web Analytics section explains that automatic setup can count `mta-sts` hosts, and how to turn that off with a Configuration Rule.
- `src/index.js` now starts with an SPDX license identifier and has short comments. There are no code changes.

No action is needed when upgrading.

## [2.1.1] - 2026-12-23

### Changed

- README: the section "Connecting this repository to an existing Worker" was removed. There are no code changes.

No action is needed when upgrading.

## [2.1.0] - 2026-12-23

### Added

- Each configuration `500` writes one structured `console.error` line with `event` `config_error` and the names of the variables that are wrong for that request, each marked `missing` or `invalid`. Variable values are not logged. The client response is unchanged.

### Changed

- README: Custom Domain is the recommended way to attach every `mta-sts` host. Route is documented as the alternative that needs a proxied DNS record and, for alias hosts on a full setup, Total TLS, an advanced certificate or a custom certificate.
- README: the Logs and traces section documents the new error line and Workers Logs filters. The Variables table cells for `APEX_DOMAINS` and `APEX_MX`, and the `APEX_DOMAINS` section, are split into shorter parts.

No action is needed when upgrading.

## [2.0.2] - 2026-12-23

### Added

- Deploy to Cloudflare button in the README. Behaviour is unchanged.

## [2.0.1] - 2026-12-23

### Changed

- The licence is now 0BSD instead of CC0 1.0. Versions up to and including 2.0.0 were released under CC0 1.0. Behaviour is unchanged.

## [2.0.0] - 2026-12-23

### Added

- Required variable `APEX_DOMAINS`: comma-separated primary domains. **Breaking change:** 2.0.0 returns `500` for every policy request until this variable is set. Version 1.x ignores it, so it can be set before the deploy.

### Changed

- Apex versus subdomain is chosen from `APEX_DOMAINS`, not by counting labels. A host such as `mta-sts.example.co.uk` can receive the `APEX_*` policy.
- A request host may end with one trailing dot. More than one trailing dot returns `404`. Hosts that are not a listed domain or below one return `404`.
- Each `mx` value must be an RFC 8461 pattern: a host name, optionally with `*.` as the entire left-most label. Invalid entries return `500`. One trailing dot is stripped; otherwise the entry is emitted as written.
- Mode `none` may omit MX. Modes `enforce` and `testing` still need at least one MX.
- `max_age` accepts `0` through `31557600`, with at most 10 digits, matching RFC 8461. Missing or malformed values still return `500`.
- Documented Node.js requirement is `>=22.19.0`, matching Wrangler 4.177.0.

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
