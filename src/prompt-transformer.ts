/**
 * Transform Pi's current structured system-prompt sections from path-based
 * skill loading to name-based loading through this extension's `skill` tool.
 */

export const PI_SKILL_INSTRUCTIONS = [
	"Use the read tool to load a skill's file when the task matches its description.",
	"Use bash to load a skill's file when the task matches its description.",
	"Load a skill's file when the task matches its description.",
] as const;

export const PI_SKILL_PATH_RULE =
	"Resolve relative paths against the skill's directory (parent of SKILL.md). Use absolute paths in tool calls.";

export const SKILL_INSTRUCTION =
	"Use the skill tool to load a skill by name when the task matches its description.";

export const PI_DOCS_NAME = "pi-docs";

export const PI_DOCS_DESC =
	"Read documentation and development guides for pi itself, its SDK, extensions, themes, skills, and TUI.";

export type TransformWarningCode =
	| "instruction-not-found"
	| "catalog-not-found"
	| "location-format-changed"
	| "docs-section-malformed"
	| "skills-section-malformed";

export interface TransformWarning {
	code: TransformWarningCode;
	message: string;
}

export interface SkillSectionTransformResult {
	content: string;
	warnings: TransformWarning[];
	modified: boolean;
}

export interface SystemSectionsTransformResult {
	capturedDocs: string | null;
	warnings: TransformWarning[];
	modified: boolean;
}

const AVAILABLE_SKILLS_BLOCK = /<available_skills>\n[\s\S]*?\n<\/available_skills>/u;
const LOCATION_LINE = /^[ \t]*<location>[^\r\n]*<\/location>\r?\n?/gmu;

function piDocsCatalogEntry(): string {
	return (
		"  <skill>\n" +
		`    <name>${PI_DOCS_NAME}</name>\n` +
		`    <description>${PI_DOCS_DESC}</description>\n` +
		"  </skill>"
	);
}

export function createPiDocsSkillSection(): string {
	return [
		"The following skills provide specialized instructions for specific tasks.",
		SKILL_INSTRUCTION,
		"",
		"<available_skills>",
		piDocsCatalogEntry(),
		"</available_skills>",
	].join("\n");
}

/** Extract the inner text of one current Pi system-prompt section. */
export function extractPromptSection(prompt: string, name: string): string | null {
	const opening = `<${name}>\n`;
	const closing = `\n</${name}>`;
	const start = prompt.indexOf(opening);
	if (start === -1) return null;

	const contentStart = start + opening.length;
	const end = prompt.indexOf(closing, contentStart);
	return end === -1 ? null : prompt.slice(contentStart, end);
}

/** Transform the unwrapped contents of Pi's current `skills` section. */
export function transformSkillSection(
	content: string,
	includePiDocs: boolean,
): SkillSectionTransformResult {
	const warnings: TransformWarning[] = [];
	let transformed = content;

	const nativeInstruction = PI_SKILL_INSTRUCTIONS.find((line) => transformed.includes(line));
	if (nativeInstruction) {
		transformed = transformed.replace(nativeInstruction, SKILL_INSTRUCTION);
	} else if (!transformed.includes(SKILL_INSTRUCTION)) {
		warnings.push({
			code: "instruction-not-found",
			message:
				"未找到 Pi 1.6.1 的 skill 加载指令；未改写该指令，其余已识别的 skills 结构仍按当前规则处理。",
		});
	}

	transformed = transformed
		.replace(`${PI_SKILL_PATH_RULE}\n`, "")
		.replace(PI_SKILL_PATH_RULE, "");

	const catalogMatch = transformed.match(AVAILABLE_SKILLS_BLOCK);
	if (!catalogMatch) {
		warnings.push({
			code: "catalog-not-found",
			message: "未找到 Pi 1.6.1 的 <available_skills> 目录；已保留未识别内容。",
		});
		return {
			content: transformed,
			warnings,
			modified: transformed !== content,
		};
	}

	let catalog = catalogMatch[0].replace(LOCATION_LINE, "");
	if (catalog.includes("<location>")) {
		warnings.push({
			code: "location-format-changed",
			message: "skills 目录仍包含未识别的 <location>；Pi 的目录格式可能已变化。",
		});
	}

	if (includePiDocs && !catalog.includes(`<name>${PI_DOCS_NAME}</name>`)) {
		catalog = catalog.replace(
			"</available_skills>",
			`${piDocsCatalogEntry()}\n</available_skills>`,
		);
	}

	transformed = transformed.replace(catalogMatch[0], catalog);
	return {
		content: transformed,
		warnings,
		modified: transformed !== content,
	};
}

/**
 * Mutate the structured system-message sections used for the provider request.
 * Pi stores each section value with its XML wrapper.
 */
export function transformSystemPromptSections(
	sections: Record<string, string | null>,
	existingCapturedDocs: string | null,
	sinkDocs = true,
): SystemSectionsTransformResult {
	let capturedDocs = existingCapturedDocs;
	let modified = false;
	const warnings: TransformWarning[] = [];

	if (sinkDocs && typeof sections.docs === "string") {
		const docs = extractPromptSection(sections.docs, "docs");
		if (docs === null) {
			warnings.push({
				code: "docs-section-malformed",
				message: "Pi 的 docs section 结构与 1.6.1 不一致；已保留该 section。",
			});
		} else {
			capturedDocs = docs.trim();
			sections.docs = null;
			modified = true;
		}
	}

	if (typeof sections.skills === "string") {
		const skills = extractPromptSection(sections.skills, "skills");
		if (skills === null) {
			warnings.push({
				code: "skills-section-malformed",
				message: "Pi 的 skills section 结构与 1.6.1 不一致；已保留该 section。",
			});
		} else {
			const result = transformSkillSection(skills, capturedDocs !== null);
			warnings.push(...result.warnings);
			if (result.modified) {
				sections.skills = `<skills>\n${result.content}\n</skills>`;
				modified = true;
			}
		}
	}

	return { capturedDocs, warnings, modified };
}
