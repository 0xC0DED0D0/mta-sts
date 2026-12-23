// Checks formatting rules that matter in this repo:
// tab indentation, no trailing whitespace, valid syntax.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const roots = ["src", "test", "scripts", "wrangler.jsonc", "package.json", ".editorconfig"];
const files = [];

function walk(path) {
	if (statSync(path).isDirectory()) {
		for (const entry of readdirSync(path)) {
			walk(join(path, entry));
		}
	} else {
		files.push(path);
	}
}

for (const root of roots) {
	walk(root);
}

const problems = [];
for (const file of files) {
	const text = readFileSync(file, "utf8");
	const lines = text.split("\n");
	lines.forEach((line, index) => {
		const where = `${file}:${index + 1}`;
		if (/^\t* +/.test(line) && line.trim() !== "") {
			problems.push(`${where}: indent with tabs, not spaces`);
		}
		if (/[ \t]+$/.test(line)) {
			problems.push(`${where}: trailing whitespace`);
		}
		if (line.includes("\r")) {
			problems.push(`${where}: CRLF line ending`);
		}
	});
	if (file.endsWith(".js") || file.endsWith(".mjs")) {
		try {
			execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
		} catch (error) {
			problems.push(`${file}: syntax error\n${error.stderr}`);
		}
	}
	if (file === "package.json") {
		try {
			JSON.parse(text);
		} catch (error) {
			problems.push(`${file}: invalid JSON: ${error.message}`);
		}
	}
}

if (problems.length > 0) {
	console.error(problems.join("\n"));
	process.exit(1);
}
console.log(`lint ok (${files.length} files)`);
