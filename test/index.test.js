import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const PATH = "/.well-known/mta-sts.txt";

const env = {
	APEX_DOMAINS: "example.com",
	APEX_MX: "mail.protonmail.ch, mailsec.protonmail.ch",
	APEX_MODE: "enforce",
	APEX_MAX_AGE: "604800",
	SUBDOMAIN_MX: "mx1.simplelogin.co,mx2.simplelogin.co",
	SUBDOMAIN_MODE: "testing",
	SUBDOMAIN_MAX_AGE: "86400",
};

const APEX_BODY =
	"version: STSv1\nmode: enforce\nmx: mail.protonmail.ch\nmx: mailsec.protonmail.ch\nmax_age: 604800\n";
const SUBDOMAIN_BODY =
	"version: STSv1\nmode: testing\nmx: mx1.simplelogin.co\nmx: mx2.simplelogin.co\nmax_age: 86400\n";

function call(host, { method = "GET", path = PATH, vars = env } = {}) {
	return worker.fetch(new Request(`https://${host}${path}`, { method }), vars);
}

async function assertPolicy(res, body) {
	assert.equal(res.status, 200);
	assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
	assert.equal(res.headers.get("cache-control"), "public, max-age=3600");
	assert.equal(await res.text(), body);
}

async function assertStatus(res, status, body) {
	assert.equal(res.status, status);
	assert.equal(await res.text(), body);
}

test("apex host gets the APEX policy with exact body and headers", async () => {
	await assertPolicy(await call("mta-sts.example.com"), APEX_BODY);
});

test("subdomain host gets the SUBDOMAIN policy", async () => {
	await assertPolicy(await call("mta-sts.alias.example.com"), SUBDOMAIN_BODY);
});

test("host name is matched case-insensitively", async () => {
	const res = await call("MTA-STS.Example.COM");
	assert.equal(res.status, 200);
	assert.match(await res.text(), /mode: enforce/);
});

test("HEAD returns headers and no body", async () => {
	const res = await call("mta-sts.example.com", { method: "HEAD" });
	assert.equal(res.status, 200);
	assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
	assert.equal(res.headers.get("cache-control"), "public, max-age=3600");
	assert.equal(res.body, null);
});

test("HEAD on a subdomain returns the SUBDOMAIN headers and no body", async () => {
	const res = await call("mta-sts.alias.example.com", { method: "HEAD" });
	assert.equal(res.status, 200);
	assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
	assert.equal(res.headers.get("cache-control"), "public, max-age=3600");
	assert.equal(res.body, null);
});

for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
	test(`${method} returns 405 with Allow`, async () => {
		const res = await call("mta-sts.example.com", { method });
		assert.equal(res.status, 405);
		assert.equal(res.headers.get("allow"), "GET, HEAD");
		assert.equal(await res.text(), "Method not allowed\n");
	});
}

for (const path of ["/", "/mta-sts.txt", "/.well-known/mta-sts.txt/", "/.well-known/other.txt"]) {
	test(`wrong path ${path} returns 404`, async () => {
		const res = await call("mta-sts.example.com", { path });
		assert.equal(res.status, 404);
		assert.equal(await res.text(), "Not found\n");
	});
}

for (const host of ["example.com", "www.example.com", "mta-sts.com", "mta-sts-x.example.com", "x.mta-sts.example.com"]) {
	test(`wrong host ${host} returns 404`, async () => {
		const res = await call(host);
		assert.equal(res.status, 404);
		assert.equal(await res.text(), "Not found\n");
	});
}

test("APEX_DOMAINS is trimmed, lower-cased, and empty entries are ignored", async () => {
	const vars = { ...env, APEX_DOMAINS: "  Example.COM. , , example.net.  " };
	await assertPolicy(await call("mta-sts.example.com", { vars }), APEX_BODY);
	await assertPolicy(await call("mta-sts.example.net", { vars }), APEX_BODY);
});

test("example.co.uk listed as apex gets the APEX policy", async () => {
	const vars = { ...env, APEX_DOMAINS: "example.co.uk" };
	await assertPolicy(await call("mta-sts.example.co.uk", { vars }), APEX_BODY);
});

test("a host below example.co.uk gets the SUBDOMAIN policy", async () => {
	const vars = { ...env, APEX_DOMAINS: "example.co.uk" };
	await assertPolicy(await call("mta-sts.alias.example.co.uk", { vars }), SUBDOMAIN_BODY);
});

test("APEX_DOMAINS example.com,example.co.uk classifies the README hosts", async () => {
	const vars = { ...env, APEX_DOMAINS: "example.com,example.co.uk" };
	await assertPolicy(await call("mta-sts.example.com", { vars }), APEX_BODY);
	await assertPolicy(await call("mta-sts.example.co.uk", { vars }), APEX_BODY);
	await assertPolicy(await call("mta-sts.alias.example.com", { vars }), SUBDOMAIN_BODY);
	await assertPolicy(await call("mta-sts.alias.example.co.uk", { vars }), SUBDOMAIN_BODY);
	await assertStatus(await call("mta-sts.example.net", { vars }), 404, "Not found\n");
});

test("notexample.com does not match listed example.com", async () => {
	await assertStatus(await call("mta-sts.notexample.com"), 404, "Not found\n");
});

test("an exact match wins when both a domain and its parent are listed", async () => {
	const vars = { ...env, APEX_DOMAINS: "example.com,alias.example.com" };
	await assertPolicy(await call("mta-sts.alias.example.com", { vars }), APEX_BODY);
	await assertPolicy(await call("mta-sts.other.example.com", { vars }), SUBDOMAIN_BODY);
	await assertPolicy(await call("mta-sts.deep.alias.example.com", { vars }), SUBDOMAIN_BODY);
});

test("unknown domain returns 404", async () => {
	await assertStatus(await call("mta-sts.example.net"), 404, "Not found\n");
});

test("one trailing dot on the request host is accepted", async () => {
	await assertPolicy(await call("mta-sts.example.com."), APEX_BODY);
	await assertPolicy(await call("mta-sts.alias.example.com."), SUBDOMAIN_BODY);
});

test("more than one trailing dot on the request host returns 404", async () => {
	await assertStatus(await call("mta-sts.example.com.."), 404, "Not found\n");
	await assertStatus(await call("mta-sts.example.com..."), 404, "Not found\n");
});

for (const value of [undefined, "", "  ", " , , ", "com", "example", "*.example.com", "-example.com", "example-.com", "example.com-", "exam ple.com", "example_com.com", "example.com..", "exämple.com"]) {
	const label = value === undefined ? "missing" : JSON.stringify(value);
	test(`APEX_DOMAINS ${label} returns 500`, async () => {
		const vars = { ...env };
		if (value === undefined) {
			delete vars.APEX_DOMAINS;
		} else {
			vars.APEX_DOMAINS = value;
		}
		await assertStatus(await call("mta-sts.example.com", { vars }), 500, "Misconfigured MTA-STS policy\n");
		await assertStatus(await call("mta-sts.alias.example.com", { vars }), 500, "Misconfigured MTA-STS policy\n");
	});
}

test("a label longer than 63 in APEX_DOMAINS returns 500", async () => {
	const vars = { ...env, APEX_DOMAINS: `${"a".repeat(64)}.com` };
	await assertStatus(await call("mta-sts.example.com", { vars }), 500, "Misconfigured MTA-STS policy\n");
});

test("an APEX_DOMAINS name longer than 253 returns 500", async () => {
	const vars = { ...env, APEX_DOMAINS: `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(62)}` };
	assert.equal(vars.APEX_DOMAINS.length, 254);
	await assertStatus(await call("mta-sts.example.com", { vars }), 500, "Misconfigured MTA-STS policy\n");
});

test("invalid APEX_DOMAINS still yields 405 and 404 before configuration", async () => {
	const vars = { ...env };
	delete vars.APEX_DOMAINS;
	const method = await call("mta-sts.example.com", { method: "POST", vars });
	assert.equal(method.status, 405);
	assert.equal(method.headers.get("allow"), "GET, HEAD");
	await assertStatus(await call("mta-sts.example.com", { path: "/", vars }), 404, "Not found\n");
	await assertStatus(await call("example.com", { vars }), 404, "Not found\n");
});

for (const prefix of ["APEX", "SUBDOMAIN"]) {
	const host = prefix === "APEX" ? "mta-sts.example.com" : "mta-sts.alias.example.com";
	const cases = {
		[`${prefix}_MX`]: ["", " , ,", undefined],
		[`${prefix}_MODE`]: ["", "strict", "enforce-ish", undefined],
		[`${prefix}_MAX_AGE`]: ["", "-1", "1.5", "1e6", "abc", undefined],
	};
	for (const [name, values] of Object.entries(cases)) {
		for (const value of values) {
			const label = value === undefined ? "missing" : JSON.stringify(value);
			test(`${name} ${label} returns 500`, async () => {
				const vars = { ...env };
				if (value === undefined) {
					delete vars[name];
				} else {
					vars[name] = value;
				}
				const res = await call(host, { vars });
				assert.equal(res.status, 500);
				assert.equal(await res.text(), "Misconfigured MTA-STS policy\n");
			});
		}
	}
}

test("a broken SUBDOMAIN config does not affect the apex host", async () => {
	const vars = { ...env };
	delete vars.SUBDOMAIN_MX;
	assert.equal((await call("mta-sts.example.com", { vars })).status, 200);
	assert.equal((await call("mta-sts.alias.example.com", { vars })).status, 500);
});

test("MX list is trimmed and empty entries are dropped", async () => {
	const vars = { ...env, APEX_MX: "  mx1.example.net ,, mx2.example.net ,  " };
	const res = await call("mta-sts.example.com", { vars });
	assert.equal(
		await res.text(),
		"version: STSv1\nmode: enforce\nmx: mx1.example.net\nmx: mx2.example.net\nmax_age: 604800\n",
	);
});

test("MX case is preserved and one trailing dot is stripped", async () => {
	const vars = { ...env, APEX_MX: "Mail.Example.NET." };
	const res = await call("mta-sts.example.com", { vars });
	assert.equal(
		await res.text(),
		"version: STSv1\nmode: enforce\nmx: Mail.Example.NET\nmax_age: 604800\n",
	);
});

test("wildcard MX is accepted", async () => {
	const vars = { ...env, APEX_MX: "*.example.net" };
	await assertPolicy(
		await call("mta-sts.example.com", { vars }),
		"version: STSv1\nmode: enforce\nmx: *.example.net\nmax_age: 604800\n",
	);
});

for (const mx of [
	"mx:example.net",
	"mx.example.net\r\ninjected: 1",
	"mx.example.net\ninjected: 1",
	"mx example.net",
	"mx_example.net",
	"*.*.example.net",
	"*example.net",
	"mx.*.example.net",
	"*",
	"example.net..",
	"-mx.example.net",
	"mx-.example.net",
]) {
	test(`invalid MX ${JSON.stringify(mx)} returns 500`, async () => {
		const vars = { ...env, APEX_MX: mx };
		await assertStatus(await call("mta-sts.example.com", { vars }), 500, "Misconfigured MTA-STS policy\n");
	});
}

test("mode is trimmed and lower-cased, max_age is trimmed", async () => {
	const vars = { ...env, APEX_MODE: " Testing ", APEX_MAX_AGE: " 3600 " };
	const body = await (await call("mta-sts.example.com", { vars })).text();
	assert.match(body, /^mode: testing$/m);
	assert.match(body, /^max_age: 3600$/m);
});

test("mode none is accepted", async () => {
	const vars = { ...env, APEX_MODE: "none" };
	const body = await (await call("mta-sts.example.com", { vars })).text();
	assert.match(body, /^mode: none$/m);
});

test("mode none without MX emits no mx lines", async () => {
	const vars = { ...env, APEX_MODE: "none" };
	delete vars.APEX_MX;
	await assertPolicy(
		await call("mta-sts.example.com", { vars }),
		"version: STSv1\nmode: none\nmax_age: 604800\n",
	);

	const empty = { ...env, APEX_MODE: "none", APEX_MX: "  , ," };
	await assertPolicy(
		await call("mta-sts.example.com", { vars: empty }),
		"version: STSv1\nmode: none\nmax_age: 604800\n",
	);
});

test("mode none with MX validates and emits it", async () => {
	const vars = { ...env, APEX_MODE: "none", APEX_MX: "mail.example.net" };
	await assertPolicy(
		await call("mta-sts.example.com", { vars }),
		"version: STSv1\nmode: none\nmx: mail.example.net\nmax_age: 604800\n",
	);

	const bad = { ...env, APEX_MODE: "none", APEX_MX: "mail_example.net" };
	await assertStatus(await call("mta-sts.example.com", { vars: bad }), 500, "Misconfigured MTA-STS policy\n");
});

for (const prefix of ["APEX", "SUBDOMAIN"]) {
	const host = prefix === "APEX" ? "mta-sts.example.com" : "mta-sts.alias.example.com";
	test(`${prefix}_MAX_AGE 0 is accepted`, async () => {
		const vars = { ...env, [`${prefix}_MAX_AGE`]: "0" };
		const res = await call(host, { vars });
		assert.equal(res.status, 200);
		assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
		assert.match(await res.text(), /^max_age: 0$/m);
	});
	test(`${prefix}_MAX_AGE 31557600 is accepted`, async () => {
		const vars = { ...env, [`${prefix}_MAX_AGE`]: "31557600" };
		const res = await call(host, { vars });
		assert.equal(res.status, 200);
		assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
		assert.match(await res.text(), /^max_age: 31557600$/m);
	});
	test(`${prefix}_MAX_AGE 31557601 returns 500`, async () => {
		const vars = { ...env, [`${prefix}_MAX_AGE`]: "31557601" };
		const res = await call(host, { vars });
		assert.equal(res.status, 500);
		assert.equal(await res.text(), "Misconfigured MTA-STS policy\n");
	});
	test(`${prefix}_MAX_AGE with more than 10 digits returns 500`, async () => {
		const vars = { ...env, [`${prefix}_MAX_AGE`]: "00000000001" };
		await assertStatus(await call(host, { vars }), 500, "Misconfigured MTA-STS policy\n");
	});
}

function captureErrors(fn) {
	const lines = [];
	const original = console.error;
	console.error = (...args) => {
		lines.push(args);
	};
	try {
		return { result: fn(), lines };
	} finally {
		console.error = original;
	}
}

function loggedText(lines) {
	return lines.map((args) => args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" ")).join("\n");
}

async function assertConfigError(res, lines, problems) {
	assert.equal(res.status, 500);
	assert.equal(await res.text(), "Misconfigured MTA-STS policy\n");
	assert.equal(lines.length, 1);
	assert.equal(lines[0].length, 1);
	const entry = lines[0][0];
	assert.equal(entry.level, "error");
	assert.equal(entry.event, "config_error");
	assert.deepEqual(entry.variables, problems);
	assert.equal(
		entry.message,
		`Misconfigured MTA-STS policy: ${problems.map((problem) => `${problem.name} ${problem.reason}`).join(", ")}`,
	);
	const text = loggedText(lines);
	assert.equal(text.includes("mta-sts.example.com"), false);
	assert.equal(text.includes("mta-sts.alias.example.com"), false);
}

async function assertNoLog(res, lines, status) {
	assert.equal(res.status, status);
	assert.equal(lines.length, 0);
}

test("APEX_DOMAINS missing logs only that variable", async () => {
	const vars = { ...env, APEX_MX: "BAD_MX_VALUE_xyz" };
	delete vars.APEX_DOMAINS;
	const { result, lines } = captureErrors(() => call("mta-sts.example.com", { vars }));
	await assertConfigError(await result, lines, [{ name: "APEX_DOMAINS", reason: "missing" }]);
	assert.equal(loggedText(lines).includes("BAD_MX_VALUE_xyz"), false);
});

test("APEX_DOMAINS invalid logs only that variable", async () => {
	const vars = { ...env, APEX_DOMAINS: "BAD_APEX_VALUE_xyz", SUBDOMAIN_MX: "BAD_SUB_MX_xyz" };
	const { result, lines } = captureErrors(() => call("mta-sts.alias.example.com", { vars }));
	await assertConfigError(await result, lines, [{ name: "APEX_DOMAINS", reason: "invalid" }]);
	const text = loggedText(lines);
	assert.equal(text.includes("BAD_APEX_VALUE_xyz"), false);
	assert.equal(text.includes("BAD_SUB_MX_xyz"), false);
});

for (const prefix of ["APEX", "SUBDOMAIN"]) {
	const host = prefix === "APEX" ? "mta-sts.example.com" : "mta-sts.alias.example.com";

	test(`${prefix}_MX missing logs that variable`, async () => {
		const vars = { ...env };
		delete vars[`${prefix}_MX`];
		const { result, lines } = captureErrors(() => call(host, { vars }));
		await assertConfigError(await result, lines, [{ name: `${prefix}_MX`, reason: "missing" }]);
	});

	test(`${prefix}_MX with only separators logs missing`, async () => {
		const vars = { ...env, [`${prefix}_MX`]: " , ," };
		const { result, lines } = captureErrors(() => call(host, { vars }));
		await assertConfigError(await result, lines, [{ name: `${prefix}_MX`, reason: "missing" }]);
	});

	test(`${prefix}_MX invalid logs that variable`, async () => {
		const vars = { ...env, [`${prefix}_MX`]: "BAD_MX_VALUE_xyz" };
		const { result, lines } = captureErrors(() => call(host, { vars }));
		await assertConfigError(await result, lines, [{ name: `${prefix}_MX`, reason: "invalid" }]);
		assert.equal(loggedText(lines).includes("BAD_MX_VALUE_xyz"), false);
	});

	test(`${prefix}_MODE missing logs that variable`, async () => {
		const vars = { ...env };
		delete vars[`${prefix}_MODE`];
		const { result, lines } = captureErrors(() => call(host, { vars }));
		await assertConfigError(await result, lines, [{ name: `${prefix}_MODE`, reason: "missing" }]);
	});

	test(`${prefix}_MODE invalid logs that variable`, async () => {
		const vars = { ...env, [`${prefix}_MODE`]: "BAD_MODE_VALUE_xyz" };
		const { result, lines } = captureErrors(() => call(host, { vars }));
		await assertConfigError(await result, lines, [{ name: `${prefix}_MODE`, reason: "invalid" }]);
		assert.equal(loggedText(lines).includes("BAD_MODE_VALUE_xyz"), false);
	});

	test(`${prefix}_MAX_AGE missing logs that variable`, async () => {
		const vars = { ...env };
		delete vars[`${prefix}_MAX_AGE`];
		const { result, lines } = captureErrors(() => call(host, { vars }));
		await assertConfigError(await result, lines, [{ name: `${prefix}_MAX_AGE`, reason: "missing" }]);
	});

	test(`${prefix}_MAX_AGE invalid logs that variable`, async () => {
		const vars = { ...env, [`${prefix}_MAX_AGE`]: "BAD_AGE_VALUE_xyz" };
		const { result, lines } = captureErrors(() => call(host, { vars }));
		await assertConfigError(await result, lines, [{ name: `${prefix}_MAX_AGE`, reason: "invalid" }]);
		assert.equal(loggedText(lines).includes("BAD_AGE_VALUE_xyz"), false);
	});

	test(`several ${prefix} variables wrong at once are all logged`, async () => {
		const vars = {
			...env,
			[`${prefix}_MX`]: "BAD_MX_VALUE_xyz",
			[`${prefix}_MODE`]: "BAD_MODE_VALUE_xyz",
			[`${prefix}_MAX_AGE`]: "BAD_AGE_VALUE_xyz",
		};
		const { result, lines } = captureErrors(() => call(host, { vars }));
		await assertConfigError(await result, lines, [
			{ name: `${prefix}_MX`, reason: "invalid" },
			{ name: `${prefix}_MODE`, reason: "invalid" },
			{ name: `${prefix}_MAX_AGE`, reason: "invalid" },
		]);
		const text = loggedText(lines);
		assert.equal(text.includes("BAD_MX_VALUE_xyz"), false);
		assert.equal(text.includes("BAD_MODE_VALUE_xyz"), false);
		assert.equal(text.includes("BAD_AGE_VALUE_xyz"), false);
	});

	test(`${prefix} mode none without MX returns 200 and logs nothing`, async () => {
		const vars = { ...env, [`${prefix}_MODE`]: "none" };
		delete vars[`${prefix}_MX`];
		const { result, lines } = captureErrors(() => call(host, { vars }));
		const res = await result;
		await assertNoLog(res, lines, 200);
		assert.equal(await res.text(), "version: STSv1\nmode: none\nmax_age: " + env[`${prefix}_MAX_AGE`] + "\n");
	});

	test(`${prefix} missing mode does not report empty MX`, async () => {
		const vars = { ...env };
		delete vars[`${prefix}_MODE`];
		delete vars[`${prefix}_MX`];
		const { result, lines } = captureErrors(() => call(host, { vars }));
		await assertConfigError(await result, lines, [{ name: `${prefix}_MODE`, reason: "missing" }]);
	});

	test(`${prefix} invalid mode reports non-empty invalid MX`, async () => {
		const vars = { ...env, [`${prefix}_MODE`]: "strict", [`${prefix}_MX`]: "BAD_MX_VALUE_xyz" };
		const { result, lines } = captureErrors(() => call(host, { vars }));
		await assertConfigError(await result, lines, [
			{ name: `${prefix}_MX`, reason: "invalid" },
			{ name: `${prefix}_MODE`, reason: "invalid" },
		]);
		assert.equal(loggedText(lines).includes("BAD_MX_VALUE_xyz"), false);
	});
}

test("broken SUBDOMAIN config on an apex request returns 200 and logs nothing", async () => {
	const vars = { ...env, SUBDOMAIN_MX: "BAD_SUB_MX_xyz" };
	delete vars.SUBDOMAIN_MODE;
	const { result, lines } = captureErrors(() => call("mta-sts.example.com", { vars }));
	const res = await result;
	await assertNoLog(res, lines, 200);
	assert.equal(await res.text(), APEX_BODY);
});

test("200, 404 and 405 responses write no log line", async () => {
	for (const [host, options, status] of [
		["mta-sts.example.com", {}, 200],
		["mta-sts.alias.example.com", { method: "HEAD" }, 200],
		["mta-sts.example.com", { path: "/" }, 404],
		["mta-sts.example.net", {}, 404],
		["mta-sts.example.com", { method: "POST" }, 405],
	]) {
		const { result, lines } = captureErrors(() => call(host, options));
		await assertNoLog(await result, lines, status);
	}
});

test("a query string on the policy URL still gives 200", async () => {
	await assertPolicy(await call("mta-sts.example.com", { path: `${PATH}?source=test` }), APEX_BODY);
});

test("a punycode APEX_DOMAINS value works", async () => {
	const vars = { ...env, APEX_DOMAINS: "xn--fsq.example" };
	await assertPolicy(await call("mta-sts.xn--fsq.example", { vars }), APEX_BODY);
	await assertPolicy(await call("mta-sts.alias.xn--fsq.example", { vars }), SUBDOMAIN_BODY);
});

test("MX length 253 is accepted and 254 is rejected", async () => {
	const mx253 = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(61)}`;
	const mx254 = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(62)}`;
	assert.equal(mx253.length, 253);
	assert.equal(mx254.length, 254);
	await assertPolicy(
		await call("mta-sts.example.com", { vars: { ...env, APEX_MX: mx253 } }),
		`version: STSv1\nmode: enforce\nmx: ${mx253}\nmax_age: 604800\n`,
	);
	await assertStatus(
		await call("mta-sts.example.com", { vars: { ...env, APEX_MX: mx254 } }),
		500,
		"Misconfigured MTA-STS policy\n",
	);
});
