# pi-skill-tool

A pi extension that adds a Claude Code-style `skill` tool for loading additional skills by exact name.

## What It Does

- Registers `skill({ name })` for model-driven skill loading and skill-to-skill delegation.
- Preserves pi's native `/skill:name` command. User-invoked skills are expanded by pi before the model runs.
- Prevents the tool from rereading a skill that was already expanded by `/skill:name` or loaded earlier in the same turn.
- Rewrites pi's model-facing skill catalog to use the `skill` tool instead of direct file reads.
- Removes skill file locations and the now-redundant relative-path rule from that catalog.
- Exposes pi's built-in documentation as an in-memory `pi-docs` skill when the structured documentation section is available.
- Enforces pi's `disable-model-invocation` visibility rule.

The extension uses pi's current structured system-prompt API and official skill/frontmatter helpers. Physical skill results include the skill's base directory so relative references remain usable.

## Install

```bash
pi install npm:@hfrancisla/pi-skill-tool
```

Restart pi after installation if the current session does not load the extension automatically.

## Usage

User-invoked skill:

```text
/skill:grill-with-docs
```

Pi expands the command before the model runs. The model can then follow that skill and load additional skills it names:

```text
skill({"name":"grilling"})
skill({"name":"domain-modeling"})
```

The `skill` tool accepts one exact, case-sensitive skill name:

```json
{
  "name": "grilling"
}
```

A normal skill can be loaded by the model when its description matches the task. A skill with `disable-model-invocation: true` remains user-only through `/skill:name`. A repeated request for a skill already loaded in the current turn returns `already-loaded` without rereading the file.

## Tool Contract

```text
description: Load a skill's full instructions and workflow by exact name.
parameter:  { name: string }
```

A physical skill result contains its instructions and base directory. The virtual `pi-docs` skill is served from memory and does not require a skill file.

## Development

The current implementation is validated against `@earendil-works/pi-coding-agent` 1.6.1. Pi and TypeBox remain host-provided peer dependencies at runtime; matching development dependencies are installed locally for reproducible type checking.

```bash
npm install
npm run check
npm pack --dry-run
```

## Release

```bash
npm run check
npm pack --dry-run
npm publish --access public
```

This package is public and uses the MIT license.
