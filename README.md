# mta-sts

A small Cloudflare Worker that hosts [MTA-STS](https://www.rfc-editor.org/rfc/rfc8461) policies. It is built for a setup with one primary e-mail domain plus one or more alias subdomains that use a different mail provider, for example Proton Mail on `example.com` and SimpleLogin on `alias.example.com`.

One deployment serves every `mta-sts.*` host you attach to it. All policy values come from environment variables, so the code contains no domain names and the same repository can be deployed to several Cloudflare accounts.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/0xC0DED0D0/mta-sts)

The button copies this repository to your own GitHub or GitLab account and deploys the Worker to your Cloudflare account with Workers Builds. It does not set the variables, attach the `mta-sts` hosts or publish the TXT record, so continue with step 2 under [Setup](#setup).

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

Which policy it returns depends on [`APEX_DOMAINS`](#apex_domains): a listed primary domain gets `APEX_*`, and a host below a listed domain gets `SUBDOMAIN_*`. One trailing dot on the request host is ignored; more than one returns `404`.

Other responses:

| Request | Response |
| --- | --- |
| Any method other than `GET` or `HEAD` | `405` with `Allow: GET, HEAD` |
| Any other path | `404` |
| A host that does not start with `mta-sts.` | `404` |
| `APEX_DOMAINS` is missing, empty or invalid | `500 Misconfigured MTA-STS policy` (every policy request) |
| A required policy variable is missing or invalid | `500 Misconfigured MTA-STS policy` (only for the policy that needs it) |

## Variables

`APEX_DOMAINS` and the six `APEX_*` / `SUBDOMAIN_*` policy variables are required for a deployment that serves both kinds of host. Set them as plain-text variables on the Worker (**Settings > Variables and Secrets**). They are not secret.

| Variable | Allowed values | Example |
| --- | --- | --- |
| [`APEX_DOMAINS`](#apex_domains) | Comma-separated primary domains.<br>Entries are trimmed, empty entries are ignored, names are lower-cased, and one trailing dot is stripped.<br>Each name must be a host name with at least two labels: letters, digits and hyphens, no leading or trailing hyphen in a label, labels at most 63 characters, total at most 253.<br>Internationalized domains must be in A-label (`xn--`) form. No wildcards. | `example.com,example.co.uk` |
| `APEX_MX` | Comma-separated MX patterns as in RFC 8461: a host name, optionally with `*.` as the entire left-most label.<br>ASCII letters, digits and hyphens only, with the same length limits as `APEX_DOMAINS`.<br>Spaces around entries and empty entries are ignored. One trailing dot is stripped; otherwise the entry is emitted as written, including case.<br>Required unless the matching mode is `none`. | `mail.protonmail.ch,mailsec.protonmail.ch` |
| `APEX_MODE` | `testing`, `enforce` or `none` (case-insensitive) | `enforce` |
| `APEX_MAX_AGE` | Whole number of seconds from `0` to `31557600` inclusive, at most 10 digits. RFC 8461 allows a non-negative integer with maximum `31557600` (about one year). | `604800` |
| `SUBDOMAIN_MX` | Same as `APEX_MX` | `mx1.simplelogin.co,mx2.simplelogin.co` |
| `SUBDOMAIN_MODE` | Same as `APEX_MODE` | `testing` |
| `SUBDOMAIN_MAX_AGE` | Same as `APEX_MAX_AGE` | `86400` |

The `mx` entries must match the host names in the domain's MX records, otherwise senders that enforce the policy will refuse your mail.

## `APEX_DOMAINS`

The Worker has two policies: `APEX_*` for a primary e-mail domain, and `SUBDOMAIN_*` for alias subdomains that use another mail provider. It has to know which policy a request host should get.

A host name alone does not show where the primary domain starts. `example.com` and `example.co.uk` are both primary domains, but they have a different number of labels. `alias.example.com` has as many labels as `example.co.uk`.

Cloudflare does not tell the Worker which zone a request belongs to. The list is a variable, rather than the Public Suffix List, so there is no dependency to keep updated, and you already know your own domains.

The Worker removes `mta-sts.` from the request host and compares the rest with the list. With `APEX_DOMAINS=example.com,example.co.uk`:

| Request host | Result | Reason |
| --- | --- | --- |
| `mta-sts.example.com` | `APEX_*` | `example.com` is listed |
| `mta-sts.example.co.uk` | `APEX_*` | `example.co.uk` is listed |
| `mta-sts.alias.example.com` | `SUBDOMAIN_*` | below listed `example.com` |
| `mta-sts.alias.example.co.uk` | `SUBDOMAIN_*` | below listed `example.co.uk` |
| `mta-sts.example.net` | `404` | `example.net` is not listed, and is not below a listed domain |

Enter one value if the Cloudflare account has one primary domain. If several primary domains share the same Worker, separate them with commas.

Enter `example.com`, not `mta-sts.example.com`, `https://example.com` or `*.example.com`.

Do not list alias subdomains: they are recognized automatically, and listing one gives it the `APEX_*` policy.

All listed domains share the one `APEX_*` policy, so they must use the same mail provider. Otherwise use separate deployments.

If every policy request returns `500`, `APEX_DOMAINS` may be missing or invalid. If an `mta-sts.` host returns `404`, its domain may be missing from the list.

## Setup

These steps assume the domain's DNS is on Cloudflare.

1. **Create the Worker.** Use the Deploy to Cloudflare button at the top, deploy this repository with `npx wrangler deploy`, or connect it to a Worker named `mta-sts` with Workers Builds. With Workers Builds, no build command is needed and the default deploy command `npx wrangler deploy` is right. Keep the name `mta-sts` on the button's setup page; the Worker name must be `mta-sts`, matching `wrangler.jsonc`.
2. **Set the variables** in the dashboard under **Workers & Pages > mta-sts > Settings > Variables and Secrets**. Include `APEX_DOMAINS` and the six policy variables. `keep_vars` in `wrangler.jsonc` keeps later deploys from deleting them.
3. **Attach each `mta-sts` host** under **Settings > Domains & Routes > Add**:
	- *Custom Domain* (recommended for every `mta-sts` host): add `mta-sts.example.com` and `mta-sts.alias.example.com`. Cloudflare creates the DNS record and a certificate for that exact host name, including multi-level names such as `mta-sts.alias.example.com`. No paid add-on is required. See [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
	- *Route* (alternative): add a route such as `mta-sts.example.com/*`. The host needs a [proxied DNS record](https://developers.cloudflare.com/workers/configuration/routing/routes/). On a full setup, [Universal SSL](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/limitations/) covers only the apex and first-level names, so `mta-sts.example.com` is covered but `mta-sts.alias.example.com` is not. Without a valid certificate, senders cannot fetch the policy. For those alias hosts, enable [Total TLS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/total-tls/) or order an [advanced certificate](https://developers.cloudflare.com/ssl/edge-certificates/advanced-certificate-manager/) (both need the paid Advanced Certificate Manager add-on), or upload a [custom certificate](https://developers.cloudflare.com/ssl/edge-certificates/custom-certificates/) (Business and Enterprise plans).

	Routes and custom domains set in the dashboard survive deploys, because `wrangler.jsonc` has no `routes` key.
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

## Logs and traces

`wrangler.jsonc` turns on Workers Logs, traces and Issues for all requests. Change the `observability` block if you want less logging; settings changed only in the dashboard are replaced at the next deploy.

When a policy request returns `500`, the Worker writes one `console.error` line that names every variable that is wrong for that request, each with `missing` or `invalid`. The Worker writes variable names and reasons only. It never writes variable values, the host, URL, headers or IP. Example:

```js
{
	level: "error",
	message: "Misconfigured MTA-STS policy: SUBDOMAIN_MX missing, SUBDOMAIN_MAX_AGE invalid",
	event: "config_error",
	variables: [
		{ name: "SUBDOMAIN_MX", reason: "missing" },
		{ name: "SUBDOMAIN_MAX_AGE", reason: "invalid" },
	],
}
```

In Workers Logs, filter with:

| Filter | Meaning |
| --- | --- |
| `$metadata.level` equals `error` | all error-level lines, including configuration errors |
| `$metadata.message` includes a variable name, for example `SUBDOMAIN_MX` | that variable was reported |
| `event` equals `config_error` | this Worker's configuration errors |

Cloudflare adds the request method, URL and Ray ID to the stored console line. Invocation logs, which are on in this repository, also contain request headers and related request metadata.

## Web Analytics

If Cloudflare Web Analytics (also called Real User Monitoring, RUM) uses automatic setup on the zone, `mta-sts` hosts can show up in its statistics.

The Worker does not cause this and cannot prevent it in code. All of its own responses are plain text, and Cloudflare injects its script only into HTML. Cloudflare's own HTML pages on the same host, for example the `403` page from a WAF custom rule, can get the script, and those pages are sent without the Worker running. A visit counts only if a browser runs the script. Mail servers fetching the policy do not.

The optional fix is a Configuration Rule on the zone (**Rules > Configuration Rules**) with this expression and the setting [Disable Real User Monitoring (RUM)](https://developers.cloudflare.com/rules/configuration-rules/settings/):

```
starts_with(http.host, "mta-sts.")
```

The rule covers every `mta-sts` host in that zone, including alias hosts such as `mta-sts.alias.example.com`. Repeat it in each zone. It does not change the policy or the analytics for the rest of the site.

Configuration Rules are available on the Free plan. Web Analytics' own rules, which can exclude host names, are not: the limit on Free is 0. See [Web Analytics limits](https://developers.cloudflare.com/web-analytics/limits/).

To check, request an HTML page on the host, such as a WAF block page. The command is meaningful only if the host returns HTML there, and it should print `0`:

```sh
curl -s -A "Mozilla/5.0" -H "Accept: text/html" https://mta-sts.example.com/ | grep -c cloudflareinsights
```

## Development

Requires Node.js 22.19.0 or later.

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

- There is one policy for the apex and one shared by all alias subdomains. Two alias subdomains with different providers need separate deployments.
- The Worker does not set `X-Content-Type-Options` or other security headers itself. On Cloudflare, `nosniff` can come from the zone's HSTS setting (**SSL/TLS > Edge Certificates**).
- The Worker only serves the policy file. The `_mta-sts` TXT record, MX records and TLS reporting are managed in DNS.

## License

[0BSD](LICENSE).
