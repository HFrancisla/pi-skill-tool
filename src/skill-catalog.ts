import { readFileSync } from "node:fs";
import {
	stripFrontmatter,
	type Skill,
} from "@earendil-works/pi-coding-agent";
import { PI_DOCS_NAME } from "./prompt-transformer.ts";

export type SkillResolveResult =
	| {
			ok: true;
			kind: "physical";
			name: string;
			content: string;
			filePath: string;
			baseDir: string;
			sourceInfo: Skill["sourceInfo"];
	  }
	| {
			ok: true;
			kind: "virtual";
			name: string;
			content: string;
	  }
	| {
			ok: false;
			error: "not-found";
			requestedName: string;
			available: string[];
			message: string;
	  }
	| {
			ok: false;
			error: "user-only";
			skillName: string;
			message: string;
	  }
	| {
			ok: false;
			error: "empty-body";
			skillName: string;
			filePath: string;
			message: string;
	  }
	| {
			ok: false;
			error: "no-skills";
			message: string;
	  };

export type FileReader = (filePath: string) => string | null;

export function defaultFileReader(filePath: string): string | null {
	try {
		const body = stripFrontmatter(readFileSync(filePath, "utf8")).trim();
		return body.length > 0 ? body : null;
	} catch {
		return null;
	}
}

export class SkillCatalog {
	private skills = new Map<string, Skill>();
	private capturedPiDocs: string | null = null;
	private readonly readFile: FileReader;

	constructor(readFile: FileReader = defaultFileReader) {
		this.readFile = readFile;
	}

	update(state: { skills?: readonly Skill[]; capturedDocs?: string | null }): void {
		if (state.skills !== undefined) {
			this.skills = new Map(state.skills.map((skill) => [skill.name, skill]));
		}
		if (state.capturedDocs !== undefined) {
			this.capturedPiDocs = state.capturedDocs;
		}
	}

	getCapturedDocs(): string | null {
		return this.capturedPiDocs;
	}

	getCallableNames(): string[] {
		const names = [...this.skills.values()]
			.filter((skill) => !skill.disableModelInvocation)
			.map((skill) => skill.name);

		if (this.capturedPiDocs && !names.includes(PI_DOCS_NAME)) {
			names.push(PI_DOCS_NAME);
		}
		return names;
	}

	resolve(rawRequestedName: string): SkillResolveResult {
		const requestedName = rawRequestedName.trim();
		const skill = this.skills.get(requestedName);

		if (!skill && requestedName === PI_DOCS_NAME && this.capturedPiDocs) {
			return {
				ok: true,
				kind: "virtual",
				name: PI_DOCS_NAME,
				content: this.capturedPiDocs,
			};
		}

		if (!skill && this.skills.size === 0 && !this.capturedPiDocs) {
			return {
				ok: false,
				error: "no-skills",
				message: "No skills are loaded in this session.",
			};
		}

		if (!skill) {
			const available = this.getCallableNames();
			return {
				ok: false,
				error: "not-found",
				requestedName,
				available,
				message:
					`No skill named "${requestedName}". ` +
					`Available: ${available.join(", ") || "(none)"}`,
			};
		}

		if (skill.disableModelInvocation) {
			return {
				ok: false,
				error: "user-only",
				skillName: skill.name,
				message:
					`Skill "${skill.name}" is user-invocable only ` +
					"(disable-model-invocation: true). " +
					`Ask the user to run /skill:${skill.name}.`,
			};
		}

		const body = this.readFile(skill.filePath);
		if (body === null) {
			return {
				ok: false,
				error: "empty-body",
				skillName: skill.name,
				filePath: skill.filePath,
				message: `Skill "${skill.name}" has an empty or unreadable body (${skill.filePath}).`,
			};
		}

		return {
			ok: true,
			kind: "physical",
			name: skill.name,
			content: `Base directory: ${skill.baseDir}\n\n${body}`,
			filePath: skill.filePath,
			baseDir: skill.baseDir,
			sourceInfo: skill.sourceInfo,
		};
	}
}
