import { readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { describe, expect, test } from "bun:test"
import { fromMarkdown } from "mdast-util-from-markdown"
import { gfmFromMarkdown } from "mdast-util-gfm"
import { gfm } from "micromark-extension-gfm"
import { visit } from "unist-util-visit"
import { preprocessMarkdownBody } from "../src/ui/preprocessMarkdown.ts"

// Collect text-node values from the rendered markdown, skipping anything
// inside code/inlineCode where literal angle brackets are legitimate.
const proseText = (markdown: string): string => {
	const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] })
	const parts: string[] = []
	visit(tree, (node) => {
		if (node.type === "code" || node.type === "inlineCode") return "skip"
		if (node.type === "text") parts.push(node.value)
		return
	})
	return parts.join("\n")
}

describe("preprocessMarkdownBody — HTML comments", () => {
	test("strips a single inline HTML comment, collapsing the flanking whitespace seam", () => {
		expect(preprocessMarkdownBody("before <!-- hidden --> after")).toBe("before after")
	})
})

describe("preprocessMarkdownBody — code regions are inviolate", () => {
	test("preserves HTML comments inside fenced code blocks", () => {
		const input = ["before <!-- gone -->", "", "```html", "<!-- kept -->", "```", "", "after"].join("\n")
		const output = preprocessMarkdownBody(input)
		expect(output).toContain("<!-- kept -->")
		expect(output).not.toContain("<!-- gone -->")
	})

	test("preserves HTML comments inside inline backtick spans", () => {
		const output = preprocessMarkdownBody("see `<!-- inline -->` and <!-- gone -->")
		expect(output).toContain("`<!-- inline -->`")
		expect(output).not.toContain("<!-- gone -->")
	})
})

describe("preprocessMarkdownBody — issue refs", () => {
	test("rewrites #NNN to a ghui://issue-ref/<repo>/NNN markdown link when repository is supplied", () => {
		const output = preprocessMarkdownBody("see #123 for context", { repository: "owner/repo" })
		expect(output).toContain("[#123](ghui://issue-ref/owner%2Frepo/123)")
		expect(output).not.toMatch(/(^|[^[\w])#123\b/)
	})

	test("leaves #NNN as plain text when no repository is supplied", () => {
		const output = preprocessMarkdownBody("see #123 for context")
		expect(output).toContain("#123")
		expect(output).not.toContain("ghui://")
		expect(output).not.toContain("](")
	})

	test("rewrites @user mentions to GitHub profile links", () => {
		const output = preprocessMarkdownBody("thanks @joel-kuijper for the review")
		expect(output).toContain("[@joel-kuijper](https://github.com/joel-kuijper)")
	})

	test("does not rewrite email-like @ tokens", () => {
		const output = preprocessMarkdownBody("ping me at me@example.com please")
		expect(output).toContain("me@example.com")
		expect(output).not.toContain("[@example](")
	})

	test("rewrites owner/repo#NNN to a GitHub issue link", () => {
		const output = preprocessMarkdownBody("follow microsoft/vscode#42 thread")
		expect(output).toContain("[microsoft/vscode#42](https://github.com/microsoft/vscode/issues/42)")
	})

	test("preserves an existing markdown link around a ref instead of double-wrapping", () => {
		const input = "see [#5](https://other.example/issue/5) and #6"
		const output = preprocessMarkdownBody(input, { repository: "owner/repo" })
		// #5 stays pointed at the original URL (not rewrapped)
		expect(output).toContain("[#5](https://other.example/issue/5)")
		expect(output).not.toContain("[#5](ghui://")
		// #6 gets the ghui rewrite as usual
		expect(output).toContain("[#6](ghui://issue-ref/owner%2Frepo/6)")
	})
})

describe("preprocessMarkdownBody — unknown wrapper tags", () => {
	test("strips wrapper open/close pairs and keeps the inner text", () => {
		const output = preprocessMarkdownBody("plain <sub>down</sub> and <sup>up</sup> and <kbd>K</kbd> here")
		expect(output).toContain("plain")
		expect(output).toContain("down")
		expect(output).toContain("up")
		expect(output).toContain("K")
		expect(output).toContain("here")
		expect(output).not.toMatch(/<\/?(sub|sup|kbd)/i)
	})

	test("strips <b> and <i> while keeping inner content", () => {
		const output = preprocessMarkdownBody("Type: <b>Bug</b> in <i>foo</i>")
		expect(output).toContain("Type: Bug in foo")
		expect(output).not.toMatch(/<\/?(b|i)\b/i)
	})

	test("strips <div>, <span>, <p align=…>, <picture>, <source> wrappers", () => {
		const cases = [
			["<div>inside div</div>", "inside div"],
			['<span class="x">inside span</span>', "inside span"],
			['<p align="center">centered</p>', "centered"],
			["<picture><source srcset='a'/>fallback</picture>", "fallback"],
		]
		for (const [input, expected] of cases) {
			const output = preprocessMarkdownBody(input!)
			expect(output).toContain(expected!)
			expect(output).not.toMatch(/<\/?(div|span|p|picture|source)\b/i)
		}
	})
})

describe("preprocessMarkdownBody — <a>", () => {
	test("rewrites <a href>label</a> to markdown link", () => {
		const output = preprocessMarkdownBody('click <a href="https://example.com/x">here</a> please')
		expect(output).toContain("[here](https://example.com/x)")
		expect(output).not.toContain("<a ")
		expect(output).not.toContain("</a>")
	})
})

describe("preprocessMarkdownBody — <img>", () => {
	test("rewrites <img alt src> to a markdown image regardless of attribute order or self-close", () => {
		expect(preprocessMarkdownBody('see <img alt="screenshot" src="https://example.com/a.png"> here')).toContain("![screenshot](https://example.com/a.png)")
		expect(preprocessMarkdownBody('<img src="https://example.com/b.png" alt="logo" />')).toContain("![logo](https://example.com/b.png)")
	})

	test("omits alt when missing", () => {
		expect(preprocessMarkdownBody('<img src="https://example.com/c.png">')).toContain("![](https://example.com/c.png)")
	})
})

describe("preprocessMarkdownBody — <br>", () => {
	test("rewrites <br>, <br/>, <br /> (case-insensitive) to newlines", () => {
		const output = preprocessMarkdownBody("one<br>two<br/>three<br />four<BR>five")
		expect(output).toContain("one")
		expect(output).toContain("two")
		expect(output).toContain("three")
		expect(output).toContain("four")
		expect(output).toContain("five")
		expect(output).not.toMatch(/<br/i)
	})
})

describe("preprocessMarkdownBody — <details>", () => {
	test("rewrites a details block (blank-line form) as disclosure + body markdown", () => {
		const input = ["<details>", "<summary>System Info</summary>", "", "| Item | Value |", "| --- | --- |", "| CPU  | Ryzen |", "", "</details>"].join("\n")
		const output = preprocessMarkdownBody(input)
		expect(output).toContain("**▼ System Info**")
		expect(output).toContain("Item")
		expect(output).toContain("Value")
		expect(output).toContain("Ryzen")
		expect(output).not.toContain("<details")
		expect(output).not.toContain("</details>")
		expect(output).not.toContain("<summary")
	})

	test("rewrites nested details/summary blocks at both levels", () => {
		const input = [
			"<details>",
			"<summary>Outer</summary>",
			"",
			"<details>",
			"<summary>Inner</summary>",
			"",
			"inner body line",
			"",
			"</details>",
			"",
			"</details>",
		].join("\n")
		const output = preprocessMarkdownBody(input)
		expect(output).toContain("**▼ Outer**")
		expect(output).toContain("**▼ Inner**")
		expect(output).toContain("inner body line")
		expect(output).not.toContain("<details")
		expect(output).not.toContain("</details>")
	})
})

describe("preprocessMarkdownBody — whitespace after comment strip", () => {
	test("does not leak &#x20; into a task-list item after stripping an inline comment", () => {
		const input = "- [ ] <!-- {\"checkboxId\": \"abc\"} --> Trigger review"
		const output = preprocessMarkdownBody(input)
		expect(output).not.toContain("&#x20;")
		expect(output).toContain("Trigger review")
	})
})

describe("preprocessMarkdownBody — GFM alerts", () => {
	test("replaces a blockquote starting with [!NOTE] with a bolded marker", () => {
		const output = preprocessMarkdownBody("> [!NOTE]\n> Important information here.")
		expect(output).toContain("**NOTE**")
		expect(output).toContain("Important information here.")
		expect(output).not.toMatch(/\[!NOTE\]/)
		expect(output).not.toMatch(/\\\[!NOTE\\\]/)
	})

	test("handles TIP, IMPORTANT, WARNING, CAUTION variants", () => {
		for (const kind of ["TIP", "IMPORTANT", "WARNING", "CAUTION"]) {
			const output = preprocessMarkdownBody(`> [!${kind}]\n> Body here.`)
			expect(output).toContain(`**${kind}**`)
			expect(output).not.toMatch(new RegExp(`\\[!${kind}\\]`))
		}
	})

	test("leaves blockquotes alone when they don't start with an alert marker", () => {
		const output = preprocessMarkdownBody("> Normal blockquote\n> with [a link](https://example.com)")
		expect(output).toContain("Normal blockquote")
		expect(output).toContain("[a link](https://example.com)")
	})
})

describe("preprocessMarkdownBody — real-world PR/issue fixtures", () => {
	const fixtureDir = join(import.meta.dir, "fixtures", "markdown-bodies")
	const fixtures = readdirSync(fixtureDir).filter((f) => f.endsWith(".md"))

	for (const filename of fixtures) {
		test(`processes ${filename} without leaving raw HTML wrappers in prose`, () => {
			const body = readFileSync(join(fixtureDir, filename), "utf8")
			// fixture filenames are `<flag>-<owner>_<repo>-<kind>-<n>.md`
			const repoMatch = basename(filename, ".md").match(/^(?:[^-]+)-([^_]+)_([^-]+)-/)
			const repository = repoMatch ? `${repoMatch[1]}/${repoMatch[2]}` : null
			const output = preprocessMarkdownBody(body, { repository })
			const prose = proseText(output)

			// HTML wrappers we commit to handling shouldn't leak into prose text.
			// (Anything literal inside a code span / fenced code block stays.)
			expect(prose).not.toMatch(/<details\b/i)
			expect(prose).not.toMatch(/<\/details\s*>/i)
			expect(prose).not.toMatch(/<summary\b/i)
			expect(prose).not.toMatch(/<!--/)
			expect(prose).not.toMatch(/<br\b/i)
			expect(prose).not.toMatch(/<img\b/i)
			expect(prose).not.toMatch(/<sub\b/i)
			expect(prose).not.toMatch(/<sup\b/i)
		})
	}
})
