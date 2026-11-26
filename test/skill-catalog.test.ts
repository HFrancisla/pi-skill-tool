import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
	createSyntheticSourceInfo,
	type Skill,
} from "@earendil-works/pi-coding-agent";
import { SkillCatalog } from "../src/skill-catalog.ts";

function makeSkill(name: string, disableModelInvocation = false): Skill {
	const baseDir = `/skills/${name}`;
	const filePath = `${baseDir}/SKILL.md`;
	return {
		name,
		description: `Description for ${name}`,
		filePath,
		baseDir,
		sourceInfo: createSyntheticSourceInfo(filePath, { source: "test" }),
		disableModelInvocation,
	};
}

describe("SkillCatalog", () => {
	test("resolves an exact physical skill name", () => {
		const skill = makeSkill("code-review");
		const catalog = new SkillCatalog((path) =>
			path === skill.filePath ? "# Code Review Instructions" : null,
		);
		catalog.update({ skills: [skill] });

		const result = catalog.resolve("code-review");

		assert.equal(result.ok, true);
		if (result.ok && result.kind === "physical") {
			assert.equal(result.name, "code-review");
			assert.equal(result.baseDir, skill.baseDir);
			assert.equal(
				result.content,
				`Base directory: ${skill.baseDir}\n\n# Code Review Instructions`,
			);
		}
	});

	test("rejects case-mismatched names instead of applying compatibility fallback", () => {
		const skill = makeSkill("tdd");
		const catalog = new SkillCatalog(() => "# TDD");
		catalog.update({ skills: [skill] });

		const result = catalog.resolve("TDD");

		assert.equal(result.ok, false);
		if (!result.ok) assert.equal(result.error, "not-found");
	});

	test("resolves pi-docs only when current documentation was captured", () => {
		const catalog = new SkillCatalog(() => {
			throw new Error("virtual skills must not read files");
		});
		catalog.update({ skills: [], capturedDocs: "Pi documentation" });

		const result = catalog.resolve("pi-docs");

		assert.deepEqual(result, {
			ok: true,
			kind: "virtual",
			name: "pi-docs",
			content: "Pi documentation",
		});
	});

	test("reports pi-docs as available when it is the only callable skill", () => {
		const catalog = new SkillCatalog(() => null);
		catalog.update({ skills: [], capturedDocs: "Pi documentation" });

		const result = catalog.resolve("missing");

		assert.equal(result.ok, false);
		if (!result.ok) {
			assert.equal(result.error, "not-found");
			assert.deepEqual(result.available, ["pi-docs"]);
		}
	});

	test("prefers a physical pi-docs skill over the virtual name", () => {
		const skill = makeSkill("pi-docs");
		const catalog = new SkillCatalog(() => "# Physical Pi Docs");
		catalog.update({ skills: [skill], capturedDocs: "Virtual Pi documentation" });

		const result = catalog.resolve("pi-docs");

		assert.equal(result.ok, true);
		if (result.ok) {
			assert.equal(result.kind, "physical");
			assert.ok(result.content.includes("# Physical Pi Docs"));
		}
	});

	test("clears stale skills when Pi reports an empty skill list", () => {
		const catalog = new SkillCatalog(() => "# Skill");
		catalog.update({ skills: [makeSkill("tdd")] });
		catalog.update({ skills: [] });

		const result = catalog.resolve("tdd");

		assert.equal(result.ok, false);
		if (!result.ok) assert.equal(result.error, "no-skills");
	});

	test("keeps hidden skills out of model-visible names and blocks model invocation", () => {
		const catalog = new SkillCatalog(() => "# Skill");
		catalog.update({
			skills: [makeSkill("code-review"), makeSkill("grill-me", true)],
			capturedDocs: "Pi documentation",
		});

		assert.deepEqual(catalog.getCallableNames(), ["code-review", "pi-docs"]);

		const result = catalog.resolve("grill-me");
		assert.equal(result.ok, false);
		if (!result.ok) {
			assert.equal(result.error, "user-only");
			assert.ok(result.message.includes("/skill:grill-me"));
		}
	});

	test("returns empty-body when the skill file cannot be read", () => {
		const skill = makeSkill("code-review");
		const catalog = new SkillCatalog(() => null);
		catalog.update({ skills: [skill] });

		const result = catalog.resolve("code-review");

		assert.equal(result.ok, false);
		if (!result.ok) {
			assert.equal(result.error, "empty-body");
			assert.equal(result.skillName, "code-review");
		}
	});
});
