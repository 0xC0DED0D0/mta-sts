# mta-sts

A small Cloudflare Worker that hosts [MTA-STS](https://www.rfc-editor.org/rfc/rfc8461) policies. It is built for a setup with one primary e-mail domain plus one or more alias subdomains that use a different mail provider, for example Proton Mail on `example.com` and SimpleLogin on `alias.example.com`.

One deployment serves every `mta-sts.*` host you attach to it. All policy values come from environment variables, so the code contains no domain names and the same repository can be deployed to several Cloudflare accounts.

## What MTA-STS is

SMTP between mail servers uses opportunistic TLS: a sending server encrypts if it can, and an attacker in the middle can silently downgrade or redirect the connection. MTA-STS (RFC 8461) lets a domain publish a policy saying "my mail servers are these hosts, and they always support TLS with a valid certificate". Senders that support MTA-STS then refuse to deliver over an unencrypted or unverified connection.

A domain publishes MTA-STS in two parts:

1. A DNS TXT record at `_mta-sts.<domain>`, for example `v=STSv1; id=20261223T000000;`. Senders use the `id` to notice that the policy changed.
2. A policy file served over HTTPS at `https://mta-sts.<domain>/.well-known/mta-sts.txt`, with a valid certificate for that host, status 200 and no redirects.

This Worker serves part 2.

## What the Worker does

For `GET` or `HEAD` on `/.well-known/mta-sts.txt` it returns a policy like this, with `Content-Type: text/plain; charset=utf-8` and `Cache-Control: public, max-age=3600`:

```
version: STSv1
mode: enforce
mx: mail.protonmail.ch
mx: mailsec.protonmail.ch
max_age: 604800
```

Which policy it returns depends on the host name, counted in labels (the dot-separated parts):

| Request host | Labels | Variables used |
| --- | --- | --- |
| `mta-sts.example.com` | 3 | `APEX_*` |
| `mta-sts.alias.example.com` | 4 or more | `SUBDOMAIN_*` |

All alias subdomains share the one `SUBDOMAIN_*` policy.

Other responses:

| Request | Response |
| --- | --- |
| Any method other than `GET` or `HEAD` | `405` with `Allow: GET, HEAD` |
| Any other path | `404` |
| A host that does not start with `mta-sts.` or has fewer than three labels | `404` |
| A required variable is missing or invalid | `500 Misconfigured MTA-STS policy` (only for the policy that needs it) |

## Variables

All six are required. Set them as plain-text variables on the Worker (**Settings > Variables and Secrets**). They are not secret.

| Variable | Allowed values | Example |
| --- | --- | --- |
| `APEX_MX` | Comma-separated MX host names. Spaces and empty entries are ignored. A wildcard such as `*.example.net` is allowed by RFC 8461. | `mail.protonmail.ch,mailsec.protonmail.ch` |
| `APEX_MODE` | `testing`, `enforce` or `none` (case-insensitive) | `enforce` |
| `APEX_MAX_AGE` | Whole number of seconds from `1` to `31557600` inclusive. RFC 8461's maximum is `31557600` (about one year). | `604800` |
| `SUBDOMAIN_MX` | Same as `APEX_MX` | `mx1.simplelogin.co,mx2.simplelogin.co` |
| `SUBDOMAIN_MODE` | Same as `APEX_MODE` | `testing` |
| `SUBDOMAIN_MAX_AGE` | Same as `APEX_MAX_AGE` | `86400` |

The `mx` entries must match the host names in the domain's MX records, otherwise senders that enforce the policy will refuse your mail.

## Setup

These steps assume the domain's DNS is on Cloudflare.

1. **Create the Worker.** Either deploy this repository with `npx wrangler deploy`, or connect it to a Worker named `mta-sts` with Workers Builds (see [Connecting this repository to an existing Worker](#connecting-this-repository-to-an-existing-worker)). The Worker name must be `mta-sts`, matching `wrangler.jsonc`.
2. **Set the six variables** in the dashboard under **Workers & Pages > mta-sts > Settings > Variables and Secrets**. `keep_vars` in `wrangler.jsonc` keeps later deploys from deleting them.
3. **Attach each `mta-sts` host** under **Settings > Domains & Routes > Add**:
	- *Custom domain* (simplest): add `mta-sts.example.com` and `mta-sts.alias.example.com`. Cloudflare creates the DNS record and certificate for you.
	- *Route*: add a route such as `mta-sts.example.com/*` and make sure a proxied DNS record exists for that host.
4. **Publish the TXT record** for each domain that has a policy:

	```
	_mta-sts.example.com.        TXT  "v=STSv1; id=20261223T000000;"
	_mta-sts.alias.example.com.  TXT  "v=STSv1; id=20261223T000000;"
	```

	The `id` is 1 to 32 letters or digits. **Change it every time you change the policy** (a variable value), or senders keep using their cached copy until `max_age` runs out.
5. **Verify:**

	```sh
	curl -si https://mta-sts.example.com/.well-known/mta-sts.txt
	curl -si https://mta-sts.alias.example.com/.well-known/mta-sts.txt
	dig +short TXT _mta-sts.example.com
	dig +short MX example.com
	```

	Expect `HTTP/2 200`, `content-type: text/plain; charset=utf-8`, no redirect, `mx` lines that match the MX records, and a TXT record starting with `v=STSv1;`.

### Start with testing

Start every domain with `mode: testing` and a short `max_age` (for example `86400`). In testing mode senders report problems but still deliver. If you also publish a TLS reporting record (`_smtp._tls`, RFC 8460) you receive those reports. When they are clean, switch to `enforce`, raise `max_age` (for example `604800`) and change the TXT `id`.

## Connecting this repository to an existing Worker

If a Worker named `mta-sts` already runs, you can connect the repository without recreating it: **Workers & Pages > mta-sts > Settings > Builds > Connect**.

- Connecting does not build or deploy anything by itself. The next push to the production branch (`master`) builds and deploys.
- Use the default deploy command `npx wrangler deploy`. No build command is needed.
- Builds for other branches can upload preview versions. Turn off non-production branch builds in the Builds settings if you do not want them. `preview_urls: false` keeps such versions from getting public preview URLs.
- **Compare the running code with `src/index.js` first.** The first build replaces whatever code the Worker runs now.
- Routes, custom domains and variables set in the dashboard are kept: `wrangler.jsonc` has no `routes` key and sets `keep_vars: true`.

## Logs and traces

`wrangler.jsonc` turns on Workers Logs, traces and Issues for all requests. The logs contain request URLs. Change the `observability` block if you want less logging; settings changed only in the dashboard are replaced at the next deploy.

## Development

Requires Node.js 20 or later.

```sh
npm ci
npm run lint     # tabs only, no trailing whitespace, valid syntax
npm test         # node:test unit tests
npx wrangler deploy --dry-run
```

To run locally, put test values in a `.dev.vars` file (gitignored), then:

```sh
npx wrangler dev --port 8801
curl -si -H "Host: mta-sts.example.com" http://127.0.0.1:8801/.well-known/mta-sts.txt
curl -si -H "Host: mta-sts.alias.example.com" http://127.0.0.1:8801/.well-known/mta-sts.txt
```

Indent with tabs (see `.editorconfig`).

## Limitations

- Hosts are classified by counting labels, not with the Public Suffix List. Under a multi-label suffix such as `example.co.uk`, `mta-sts.example.co.uk` has four labels and gets the `SUBDOMAIN_*` policy.
- There is one policy for the apex and one shared by all alias subdomains. Two alias subdomains with different providers need separate deployments.
- The Worker does not set `X-Content-Type-Options` or other security headers itself. On Cloudflare, `nosniff` can come from the zone's HSTS setting (**SSL/TLS > Edge Certificates**).
- The Worker only serves the policy file. The `_mta-sts` TXT record, MX records and TLS reporting are managed in DNS.

## License

CC0 1.0 Universal. See [LICENSE](LICENSE).
