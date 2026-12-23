import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const PATH = "/.well-known/mta-sts.txt";

const env = {
	APEX_MX: "mail.protonmail.ch, mailsec.protonmail.ch",
	APEX_MODE: "enforce",
	APEX_MAX_AGE: "604800",
	SUBDOMAIN_MX: "mx1.simplelogin.co,mx2.simplelogin.co",
	SUBDOMAIN_MODE: "testing",
	SUBDOMAIN_MAX_AGE: "86400",
};

function call(host, { method = "GET", path = PATH, vars = env } = {}) {
	return worker.fetch(new Request(`https://${host}${path}`, { method }), vars);
}

test("apex host gets the APEX policy with exact body and headers", async () => {
	const res = await call("mta-sts.example.com");
	assert.equal(res.status, 200);
	assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
	assert.equal(res.headers.get("cache-control"), "public, max-age=3600");
	assert.equal(
		await res.text(),
		"version: STSv1\nmode: enforce\nmx: mail.protonmail.ch\nmx: mailsec.protonmail.ch\nmax_age: 604800\n",
	);
});

test("subdomain host gets the SUBDOMAIN policy", async () => {
	const res = await call("mta-sts.alias.example.com");
	assert.equal(res.status, 200);
	assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
	assert.equal(res.headers.get("cache-control"), "public, max-age=3600");
	assert.equal(
		await res.text(),
		"version: STSv1\nmode: testing\nmx: mx1.simplelogin.co\nmx: mx2.simplelogin.co\nmax_age: 86400\n",
	);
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

for (const prefix of ["APEX", "SUBDOMAIN"]) {
	const host = prefix === "APEX" ? "mta-sts.example.com" : "mta-sts.alias.example.com";
	const cases = {
		[`${prefix}_MX`]: ["", " , ,", undefined],
		[`${prefix}_MODE`]: ["", "strict", "enforce-ish", undefined],
		[`${prefix}_MAX_AGE`]: ["", "0", "-1", "1.5", "1e6", "abc", undefined],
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

for (const prefix of ["APEX", "SUBDOMAIN"]) {
	const host = prefix === "APEX" ? "mta-sts.example.com" : "mta-sts.alias.example.com";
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
}
