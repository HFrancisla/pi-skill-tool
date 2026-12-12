import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
	createSyntheticSourceInfo,
	formatSkillsForPrompt,
	type Skill,
} from "@earendil-works/pi-coding-agent";
import {
	createPiDocsSkillSection,
	extractPromptSection,
	PI_DOCS_NAME,
	PI_SKILL_INSTRUCTIONS,
	PI_SKILL_PATH_RULE,
	SKILL_INSTRUCTION,
	transformSkillSection,
	transformSystemPromptSections,
} from "../src/prompt-transformer.ts";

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

describe("transformSkillSection", () => {
	for (const reader of ["read", "bash", "indirect"] as const) {
		test(`transforms Pi 1.10.0 skill catalog for ${reader} reader`, () => {
			const content = formatSkillsForPrompt([makeSkill("code-review")], reader).trim();
			const result = transformSkillSection(content, true);

			assert.equal(result.modified, true);
			assert.deepEqual(result.warnings, []);
			assert.ok(result.content.includes(SKILL_INSTRUCTION));
			assert.ok(!result.content.includes(PI_SKILL_PATH_RULE));
			assert.ok(!result.content.includes("<location>"));
			assert.ok(result.content.includes("<name>code-review</name>"));
			assert.ok(result.content.includes(`<name>${PI_DOCS_NAME}</name>`));
		});
	}

	test("does not inject pi-docs when documentation was not captured", () => {
		const content = formatSkillsForPrompt([makeSkill("tdd")], "read").trim();
		const result = transformSkillSection(content, false);

		assert.ok(!result.content.includes(`<name>${PI_DOCS_NAME}</name>`));
	});

	test("is idempotent", () => {
		const content = formatSkillsForPrompt([makeSkill("tdd")], "read").trim();
		const first = transformSkillSection(content, true);
		const second = transformSkillSection(first.content, true);

		assert.equal(second.modified, false);
		assert.deepEqual(second.warnings, []);
		assert.equal(
			second.content.match(new RegExp(`<name>${PI_DOCS_NAME}</name>`, "gu"))?.length,
			1,
		);
	});

	test("warns when the current instruction changes without discarding recognized structure", () => {
		const content = formatSkillsForPrompt([makeSkill("tdd")], "read")
			.trim()
			.replace(PI_SKILL_INSTRUCTIONS[0], "Load skills using a future mechanism.");
		const result = transformSkillSection(content, true);

		assert.ok(result.warnings.some((warning) => warning.code === "instruction-not-found"));
		assert.ok(result.content.includes("Load skills using a future mechanism."));
		assert.ok(!result.content.includes(PI_SKILL_PATH_RULE));
		assert.ok(!result.content.includes("<location>"));
	});
});

describe("structured system prompt transformation", () => {
	test("creates a discoverable pi-docs-only section when no physical skills are visible", () => {
		const section = createPiDocsSkillSection();

		assert.ok(section.includes(SKILL_INSTRUCTION));
		assert.ok(section.includes(`<name>${PI_DOCS_NAME}</name>`));
		assert.ok(!section.includes("<location>"));
		assert.ok(!section.includes(PI_SKILL_PATH_RULE));
	});

	test("extracts only the requested wrapped section", () => {
		const prompt = [
			"<docs>",
			"Pi documentation",
			"</docs>",
			"",
			"<cwd>",
			"/workspace",
			"</cwd>",
		].join("\n");

		assert.equal(extractPromptSection(prompt, "docs"), "Pi documentation");
		assert.equal(extractPromptSection(prompt, "skills"), null);
	});

	test("preserves docs when virtual pi-docs sinking is disabled", () => {
		const sections: Record<string, string | null> = {
			docs: "<docs>\nPi documentation\n</docs>",
		};
		const result = transformSystemPromptSections(sections, null, false);

		assert.equal(result.capturedDocs, null);
		assert.equal(sections.docs, "<docs>\nPi documentation\n</docs>");
		assert.equal(result.modified, false);
	});

	test("sinks docs, transforms skills, and preserves unrelated sections", () => {
		const skills = formatSkillsForPrompt([makeSkill("code-review")], "read").trim();
		const sections: Record<string, string | null> = {
			docs: "<docs>\nPi documentation for current Pi\n</docs>",
			skills: `<skills>\n${skills}\n</skills>`,
			cwd: "<cwd>\n/workspace\n</cwd>",
		};

		const result = transformSystemPromptSections(sections, null);

		assert.equal(result.capturedDocs, "Pi documentation for current Pi");
		assert.equal(sections.docs, null);
		assert.equal(sections.cwd, "<cwd>\n/workspace\n</cwd>");
		assert.ok(sections.skills?.includes(SKILL_INSTRUCTION));
		assert.ok(!sections.skills?.includes("<location>"));
		assert.ok(sections.skills?.includes(`<name>${PI_DOCS_NAME}</name>`));
	});
});
