// SPDX-License-Identifier: 0BSD

const VALID_MODES = new Set(["enforce", "testing", "none"]);
// RFC 8461 maximum, about one year.
const MAX_MAX_AGE = 31557600;
// One ASCII DNS label, 1 to 63 characters, no leading or trailing hyphen.
// Internationalized names must be in xn-- form.
const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

function isHostname(name, minLabels) {
	if (name.length === 0 || name.length > 253) {
		return false;
	}
	const labels = name.split(".");
	return labels.length >= minLabels && labels.every((label) => LABEL.test(label));
}

function stripOneTrailingDot(value) {
	return value.endsWith(".") ? value.slice(0, -1) : value;
}

function isBlank(raw) {
	return raw == null || String(raw).trim() === "";
}

// null means missing or invalid. One bad entry rejects the whole list,
// rather than silently serving a partial list.
function readApexDomains(env) {
	const raw = env.APEX_DOMAINS;
	if (isBlank(raw)) {
		return null;
	}

	const domains = [];
	for (const part of String(raw).split(",")) {
		let domain = part.trim().toLowerCase();
		if (domain === "") {
			continue;
		}
		domain = stripOneTrailingDot(domain);
		if (!isHostname(domain, 2)) {
			return null;
		}
		domains.push(domain);
	}
	return domains.length === 0 ? null : domains;
}

function mxEntries(raw) {
	return (raw || "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
}

// A wildcard is allowed only as the entire left-most label (RFC 8461).
function mxEntryOk(entry) {
	const value = stripOneTrailingDot(entry);
	const domain = value.startsWith("*.") ? value.slice(2) : value;
	return isHostname(domain, 1) && value.length <= 253;
}

// MX may be omitted only for mode none.
function readMx(raw, required) {
	const entries = mxEntries(raw);
	if (entries.length === 0) {
		return required ? null : [];
	}

	const mx = [];
	for (const entry of entries) {
		if (!mxEntryOk(entry)) {
			return null;
		}
		mx.push(stripOneTrailingDot(entry));
	}
	return mx;
}

function readMaxAge(raw) {
	const maxAgeRaw = (raw || "").trim();
	if (!/^\d{1,10}$/.test(maxAgeRaw)) {
		return null;
	}
	const maxAge = Number(maxAgeRaw);
	return maxAge > MAX_MAX_AGE ? null : maxAge;
}

function readPolicy(env, prefix) {
	const mode = (env[`${prefix}_MODE`] || "").trim().toLowerCase();
	if (!VALID_MODES.has(mode)) {
		return null;
	}

	const mx = readMx(env[`${prefix}_MX`], mode !== "none");
	const maxAge = readMaxAge(env[`${prefix}_MAX_AGE`]);
	if (mx === null || maxAge === null) {
		return null;
	}

	return [
		"version: STSv1",
		`mode: ${mode}`,
		...mx.map((host) => `mx: ${host}`),
		`max_age: ${maxAge}`,
	].join("\n") + "\n";
}

function policyProblems(env, prefix) {
	const problems = [];
	const modeRaw = env[`${prefix}_MODE`];
	const mode = (modeRaw || "").trim().toLowerCase();
	const modeOk = VALID_MODES.has(mode);
	const mxRaw = env[`${prefix}_MX`];
	const entries = mxEntries(mxRaw);

	if (entries.length === 0) {
		if (modeOk && mode !== "none") {
			problems.push({ name: `${prefix}_MX`, reason: "missing" });
		}
	} else if (entries.some((entry) => !mxEntryOk(entry))) {
		problems.push({ name: `${prefix}_MX`, reason: "invalid" });
	}

	if (isBlank(modeRaw)) {
		problems.push({ name: `${prefix}_MODE`, reason: "missing" });
	} else if (!modeOk) {
		problems.push({ name: `${prefix}_MODE`, reason: "invalid" });
	}

	const maxAgeRaw = env[`${prefix}_MAX_AGE`];
	if (isBlank(maxAgeRaw)) {
		problems.push({ name: `${prefix}_MAX_AGE`, reason: "missing" });
	} else if (readMaxAge(maxAgeRaw) === null) {
		problems.push({ name: `${prefix}_MAX_AGE`, reason: "invalid" });
	}

	return problems;
}

// Names and reasons only. Never variable values, host, URL, headers or IP.
function logConfigError(problems) {
	const detail = problems.map((problem) => `${problem.name} ${problem.reason}`).join(", ");
	console.error({
		level: "error",
		message: `Misconfigured MTA-STS policy: ${detail}`,
		event: "config_error",
		variables: problems,
	});
}

// One trailing dot is a valid absolute host name. More than one is not.
function policyDomain(hostname) {
	const host = hostname.toLowerCase();
	if (host.endsWith("..")) {
		return null;
	}
	const name = stripOneTrailingDot(host);
	if (!name.startsWith("mta-sts.")) {
		return null;
	}
	const domain = name.slice("mta-sts.".length);
	return domain === "" ? null : domain;
}

// Exact match is tested first, so a listed name always gets APEX_*.
// Cloudflare does not tell the Worker which zone a request belongs to.
function policyPrefix(domain, apexDomains) {
	if (apexDomains.includes(domain)) {
		return "APEX";
	}
	if (apexDomains.some((apex) => domain.endsWith(`.${apex}`))) {
		return "SUBDOMAIN";
	}
	return null;
}

export default {
	fetch(request, env) {
		if (request.method !== "GET" && request.method !== "HEAD") {
			return new Response("Method not allowed\n", {
				status: 405,
				headers: { allow: "GET, HEAD" },
			});
		}

		const url = new URL(request.url);
		if (url.pathname !== "/.well-known/mta-sts.txt") {
			return new Response("Not found\n", { status: 404 });
		}

		const domain = policyDomain(url.hostname);
		if (!domain) {
			return new Response("Not found\n", { status: 404 });
		}

		const apexDomains = readApexDomains(env);
		if (!apexDomains) {
			logConfigError([{
				name: "APEX_DOMAINS",
				reason: isBlank(env.APEX_DOMAINS) ? "missing" : "invalid",
			}]);
			return new Response("Misconfigured MTA-STS policy\n", { status: 500 });
		}

		const prefix = policyPrefix(domain, apexDomains);
		if (!prefix) {
			return new Response("Not found\n", { status: 404 });
		}

		const policy = readPolicy(env, prefix);
		if (!policy) {
			logConfigError(policyProblems(env, prefix));
			return new Response("Misconfigured MTA-STS policy\n", { status: 500 });
		}

		return new Response(request.method === "HEAD" ? null : policy, {
			status: 200,
			headers: {
				"content-type": "text/plain; charset=utf-8",
				"cache-control": "public, max-age=3600",
			},
		});
	},
};
