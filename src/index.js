const VALID_MODES = new Set(["enforce", "testing", "none"]);
const MAX_MAX_AGE = 31557600;

function readPolicy(env, prefix) {
	const mx = (env[`${prefix}_MX`] || "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	const mode = (env[`${prefix}_MODE`] || "").trim().toLowerCase();
	const maxAgeRaw = (env[`${prefix}_MAX_AGE`] || "").trim();
	const maxAge = /^\d+$/.test(maxAgeRaw) ? Number(maxAgeRaw) : 0;

	if (mx.length === 0 || !VALID_MODES.has(mode) || maxAge <= 0 || maxAge > MAX_MAX_AGE) {
		return null;
	}

	return [
		"version: STSv1",
		`mode: ${mode}`,
		...mx.map((host) => `mx: ${host}`),
		`max_age: ${maxAge}`,
	].join("\n") + "\n";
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

		const parts = url.hostname.toLowerCase().split(".");
		if (parts[0] !== "mta-sts" || parts.length < 3) {
			return new Response("Not found\n", { status: 404 });
		}

		const prefix = parts.length === 3 ? "APEX" : "SUBDOMAIN";
		const policy = readPolicy(env, prefix);
		if (!policy) {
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