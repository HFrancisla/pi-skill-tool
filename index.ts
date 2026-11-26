import {
	parseSkillBlock,
	type ExtensionAPI,
	type ExtensionContext,
	type SourceInfo,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
	createPiDocsSkillSection,
	extractPromptSection,
	PI_DOCS_NAME,
	transformSkillSection,
	transformSystemPromptSections,
	type TransformWarning,
} from "./src/prompt-transformer.ts";
import { SkillCatalog } from "./src/skill-catalog.ts";

const PARAMETERS = Type.Object(
	{
		name: Type.String({
			minLength: 1,
			description: "The exact name of the skill to load.",
		}),
	},
	{ additionalProperties: false },
);

interface SkillToolDetails {
	name?: string;
	filePath?: string;
	baseDir?: string;
	sourceInfo?: SourceInfo;
	error?: "no-skills" | "not-found" | "user-only" | "empty-body" | "aborted";
	available?: string[];
	status?: "already-loaded";
}

export default function skillTool(pi: ExtensionAPI) {
	const catalog = new SkillCatalog();
	const warned = new Set<string>();
	let loadedSkillsThisTurn = new Set<string>();
	let sinkPiDocs = true;

	function warnOnce(key: string, message: string, ctx: ExtensionContext): void {
		if (warned.has(key)) return;
		warned.add(key);

		if (ctx.hasUI) {
			ctx.ui.notify(message, "warning");
		} else {
			process.emitWarning(message, { code: "PI_SKILL_TOOL" });
		}
	}

	function reportWarnings(warnings: TransformWarning[], ctx: ExtensionContext): void {
		for (const warning of warnings) {
			warnOnce(warning.code, warning.message, ctx);
		}
	}

	pi.on("before_agent_start", (event, ctx) => {
		const expandedSkill =
			event.messageType === "user" ? parseSkillBlock(event.prompt) : null;
		loadedSkillsThisTurn = new Set(expandedSkill ? [expandedSkill.name] : []);

		const docs = extractPromptSection(event.systemPrompt, "docs");
		sinkPiDocs = !event.systemPromptOptions.skills.some(
			(skill) => skill.name === PI_DOCS_NAME,
		);
		catalog.update({
			skills: event.systemPromptOptions.skills,
			capturedDocs: sinkPiDocs ? (docs?.trim() ?? null) : null,
		});
		if (!sinkPiDocs && docs !== null) {
			warnOnce(
				"pi-docs-name-conflict",
				'检测到名为 "pi-docs" 的物理 skill；将保留 Pi 原生文档 section，并由该物理 skill 占用此名称。',
				ctx,
			);
		}

		const skillsSection = extractPromptSection(event.systemPrompt, "skills");
		if (skillsSection === null) {
			const hasVisibleSkills = event.systemPromptOptions.skills.some(
				(skill) => !skill.disableModelInvocation,
			);
			if (hasVisibleSkills) {
				warnOnce(
					"skills-section-missing",
					"未找到 Pi 1.6.1 的 skills section；已保留系统提示，skill 工具仍可按名称工作。",
					ctx,
				);
			} else if (catalog.getCapturedDocs() !== null) {
				event.systemPromptOptions.sections.skills = createPiDocsSkillSection();
			}
			return;
		}

		const result = transformSkillSection(
			skillsSection,
			catalog.getCapturedDocs() !== null,
		);
		event.systemPromptOptions.sections.skills = result.content;
		reportWarnings(result.warnings, ctx);
	});

	pi.on("context_with_system", (event, ctx) => {
		for (const message of event.messages) {
			if (message.role !== "system" || !message.sections) continue;

			const result = transformSystemPromptSections(
				message.sections,
				catalog.getCapturedDocs(),
				sinkPiDocs,
			);
			catalog.update({ capturedDocs: result.capturedDocs });
			reportWarnings(result.warnings, ctx);
		}
	});

	pi.registerTool<typeof PARAMETERS, SkillToolDetails>({
		name: "skill",
		label: "Skill",
		description: "Load a skill's full instructions and workflow by exact name.",
		promptSnippet: "Load a skill's full instructions by exact name",
		promptGuidelines: [
			"skill: load additional skills by exact name; do not reload a skill already expanded in the current user prompt.",
		],
		parameters: PARAMETERS,
		executionMode: "sequential",

		async execute(_toolCallId, params, signal) {
			if (signal?.aborted) {
				return {
					content: [{ type: "text" as const, text: "Aborted." }],
					details: { error: "aborted" as const },
				};
			}

			const requestedName = params.name.trim();
			if (loadedSkillsThisTurn.has(requestedName)) {
				return {
					content: [
						{
							type: "text" as const,
							text: `Skill "${requestedName}" is already loaded in this turn. Follow it directly.`,
						},
					],
					details: { name: requestedName, status: "already-loaded" as const },
				};
			}

			const outcome = catalog.resolve(requestedName);
			if (outcome.ok) {
				loadedSkillsThisTurn.add(outcome.name);
				return {
					content: [{ type: "text" as const, text: outcome.content }],
					details:
						outcome.kind === "virtual"
							? { name: outcome.name }
							: {
									name: outcome.name,
									filePath: outcome.filePath,
									baseDir: outcome.baseDir,
									sourceInfo: outcome.sourceInfo,
								},
				};
			}

			switch (outcome.error) {
				case "not-found":
					return {
						content: [{ type: "text" as const, text: outcome.message }],
						details: { error: "not-found" as const, available: outcome.available },
					};
				case "user-only":
					return {
						content: [{ type: "text" as const, text: outcome.message }],
						details: {
							error: "user-only" as const,
							name: outcome.skillName,
						},
					};
				case "empty-body":
					return {
						content: [{ type: "text" as const, text: outcome.message }],
						details: {
							error: "empty-body" as const,
							name: outcome.skillName,
							filePath: outcome.filePath,
						},
					};
				case "no-skills":
					return {
						content: [{ type: "text" as const, text: outcome.message }],
						details: { error: "no-skills" as const },
					};
			}
		},
	});
}
