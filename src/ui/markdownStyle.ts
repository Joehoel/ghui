import { parseColor, SyntaxStyle } from "@opentui/core"
import { colors } from "./colors.js"

// Maps the markdown tree-sitter scopes opentui's MarkdownRenderable looks up
// (see `assets/markdown*/highlights.scm` in @opentui/core) onto the active
// theme palette. Re-built whenever the theme changes; callers memoize on the
// theme generation.
export const createMarkdownSyntaxStyle = () =>
	SyntaxStyle.fromStyles({
		default: { fg: parseColor(colors.text) },

		"markup.heading": { fg: parseColor(colors.count), bold: true },
		"markup.heading.1": { fg: parseColor(colors.count), bold: true },
		"markup.heading.2": { fg: parseColor(colors.count), bold: true },
		"markup.heading.3": { fg: parseColor(colors.count), bold: true },
		"markup.heading.4": { fg: parseColor(colors.count), bold: true },
		"markup.heading.5": { fg: parseColor(colors.count), bold: true },
		"markup.heading.6": { fg: parseColor(colors.count), bold: true },

		"markup.strong": { fg: parseColor(colors.text), bold: true },
		"markup.italic": { fg: parseColor(colors.text), italic: true },
		"markup.strikethrough": { fg: parseColor(colors.muted) },

		"markup.raw": { fg: parseColor(colors.inlineCode) },
		"markup.raw.block": { fg: parseColor(colors.inlineCode) },

		"markup.link": { fg: parseColor(colors.link), underline: true },
		"markup.link.label": { fg: parseColor(colors.link), underline: true },
		"markup.link.url": { fg: parseColor(colors.link), underline: true },

		"markup.list": { fg: parseColor(colors.text) },
		"markup.list.checked": { fg: parseColor(colors.status.passing) },
		"markup.list.unchecked": { fg: parseColor(colors.muted) },
		"markup.quote": { fg: parseColor(colors.muted), italic: true },

		"punctuation.special": { fg: parseColor(colors.separator) },
		"punctuation.delimiter": { fg: parseColor(colors.separator) },

		label: { fg: parseColor(colors.muted) },
		"character.special": { fg: parseColor(colors.muted) },
		"string.escape": { fg: parseColor(colors.muted) },

		// Tree-sitter highlight names used by injected code blocks. Reuse the
		// diff syntax palette so fenced code matches the diff viewer.
		keyword: { fg: parseColor(colors.accent), bold: true },
		"keyword.import": { fg: parseColor(colors.accent), bold: true },
		string: { fg: parseColor(colors.inlineCode) },
		comment: { fg: parseColor(colors.muted), italic: true },
		number: { fg: parseColor(colors.status.review) },
		boolean: { fg: parseColor(colors.status.review) },
		constant: { fg: parseColor(colors.status.review) },
		function: { fg: parseColor(colors.status.passing) },
		"function.call": { fg: parseColor(colors.status.passing) },
		constructor: { fg: parseColor(colors.status.draft) },
		type: { fg: parseColor(colors.status.draft) },
		operator: { fg: parseColor(colors.status.failing) },
		variable: { fg: parseColor(colors.text) },
		property: { fg: parseColor(colors.status.review) },
		bracket: { fg: parseColor(colors.text) },
		punctuation: { fg: parseColor(colors.text) },
	})
