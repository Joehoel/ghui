import type { Delete, Emphasis, Heading, Image, Link, LinkReference, Paragraph, PhrasingContent, RootContent, Strong, TableCell } from "mdast"
import { fromMarkdown } from "mdast-util-from-markdown"
import { gfmFromMarkdown, gfmToMarkdown } from "mdast-util-gfm"
import { toMarkdown } from "mdast-util-to-markdown"
import { gfm } from "micromark-extension-gfm"
import type { Node } from "unist"
import { SKIP, visit } from "unist-util-visit"
import { issueReferenceUrl } from "./inlineSegments.js"

export interface PreprocessContext {
	readonly repository?: string | null
}

const HTML_COMMENT_RE = /^<!--[\s\S]*-->$/
const DETAILS_OPEN_RE = /<details(?:\s[^>]*)?>/i
const DETAILS_CLOSE_RE = /<\/details\s*>/i
const SUMMARY_RE = /<summary(?:\s[^>]*)?>([\s\S]*?)<\/summary\s*>/i
const BR_RE = /^<br\s*\/?\s*>$/i
const IMG_RE = /^<img\b([^>]*?)\/?>$/i
const A_OPEN_RE = /^<a\b([^>]*)>$/i
const A_CLOSE_RE = /^<\/a\s*>$/i
// Generic HTML tag: opening `<x …>`, closing `</x>`, or self-closing `<x …/>`.
const TAG_RE = /<\/?[a-zA-Z][\w-]*\b[^>]*\/?>/g
const BARE_TAG_RE = /^<\/?[a-zA-Z][\w-]*\b[^>]*\/?>$/
// Leading marker of a GFM alert blockquote. Matches at offset 0 of a text run.
const ALERT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/

// Bare GitHub-style refs in a single text run, ordered so the more specific
// `owner/repo#NNN` form is tried before the plain `#NNN`:
//   owner/repo#NNN → cross-repo issue (groups 1=owner, 2=repo, 3=NNN)
//   #NNN           → issue ref (group 4)
//   @user          → mention (group 5)
// The leading lookbehind keeps `colors#123` and email-style `me@host` from
// matching. The mention's negative lookahead avoids matching `@user-` at a
// hyphen, and the inner `(?<!-)` prevents a trailing hyphen in the captured
// username itself.
const REF_RE =
	/(?<![A-Za-z0-9_])(?:([A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?<!-))\/([A-Za-z0-9._-]+)#([1-9]\d*)\b|#([1-9]\d*)\b|@([A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?<!-))(?![A-Za-z0-9-]))/g

// Match `name="value"`, `name='value'`, or `name=value`. Captures
// (1) attribute name, (2|3|4) value depending on which quoting form matched.
const ATTR_RE = /([a-zA-Z_:][a-zA-Z0-9_:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g

const parseAttributes = (tagBody: string): Map<string, string> => {
	const attrs = new Map<string, string>()
	for (const match of tagBody.matchAll(ATTR_RE)) {
		const name = match[1]!.toLowerCase()
		const value = match[2] ?? match[3] ?? match[4] ?? ""
		attrs.set(name, value)
	}
	return attrs
}

const imageNodeFromHtml = (value: string): Image | null => {
	const tagMatch = value.match(IMG_RE)
	if (!tagMatch) return null
	const attrs = parseAttributes(tagMatch[1] ?? "")
	const src = attrs.get("src")
	if (!src) return null
	return { type: "image", url: src, alt: attrs.get("alt") ?? "" }
}

// All mdast parents whose children are PhrasingContent. Narrowing a parent
// against this union gives us `children: PhrasingContent[]` for free.
type PhrasingParent = Paragraph | Heading | TableCell | Emphasis | Strong | Delete | Link | LinkReference

const isPhrasingParent = (parent: Node): parent is PhrasingParent =>
	parent.type === "paragraph" ||
	parent.type === "heading" ||
	parent.type === "tableCell" ||
	parent.type === "emphasis" ||
	parent.type === "strong" ||
	parent.type === "delete" ||
	parent.type === "link" ||
	parent.type === "linkReference"

// Block parents that can host raw `html` block nodes as siblings. (Other
// block parents like `table` only accept structured rows.)
type BlockHtmlParent = { type: "root" | "blockquote" | "listItem"; children: RootContent[] }

const isBlockHtmlParent = (parent: Node): parent is BlockHtmlParent => parent.type === "root" || parent.type === "blockquote" || parent.type === "listItem"

const summaryText = (raw: string): string => raw.match(SUMMARY_RE)?.[1]?.trim() ?? ""

const headingForSummary = (text: string): Paragraph => ({
	type: "paragraph",
	children: [{ type: "strong", children: [{ type: "text", value: `▼ ${text}` }] }],
})

// Find the next sibling after `openIndex` for which `predicate` is true. The
// predicate lives at the caller so they can narrow on the concrete child type
// (e.g. `n.type === "html" && CLOSE_RE.test(n.value)`).
const findSibling = <T>(children: readonly T[], openIndex: number, predicate: (child: T) => boolean): number => {
	for (let i = openIndex + 1; i < children.length; i += 1) if (predicate(children[i]!)) return i
	return -1
}

// After an inline html node is removed inside a phrasing parent, clean up the
// resulting whitespace so mdast doesn't escape it as `&#x20;`:
//   - if flanked by two text siblings, merge them with a single-space seam
//   - if it was the first/last child, trim leading/trailing whitespace from
//     the new boundary text node.
const cleanWhitespaceAt = (parent: PhrasingParent, gapIndex: number): void => {
	const left = parent.children[gapIndex - 1]
	const right = parent.children[gapIndex]
	if (left?.type === "text" && right?.type === "text") {
		const leftTrimmed = left.value.replace(/\s+$/, "")
		const rightTrimmed = right.value.replace(/^\s+/, "")
		const joiner = left.value !== leftTrimmed || right.value !== rightTrimmed ? " " : ""
		parent.children.splice(gapIndex - 1, 2, { type: "text", value: leftTrimmed + joiner + rightTrimmed })
		return
	}
	if (gapIndex === 0 && right?.type === "text") right.value = right.value.replace(/^\s+/, "")
	if (gapIndex === parent.children.length && left?.type === "text") left.value = left.value.replace(/\s+$/, "")
}

// Splice the closed <details>…</details> span at this position with a
// disclosure heading followed by the children that lived between the open and
// close tags. Returns the index of the first middle child so the visitor
// re-enters it and processes nested <details> opens.
const rewriteDetailsAt = (children: RootContent[], openIndex: number): number => {
	const open = children[openIndex]!
	if (open.type !== "html" || !DETAILS_OPEN_RE.test(open.value)) return openIndex + 1
	const closeIndex = findSibling(children, openIndex, (n) => n.type === "html" && DETAILS_CLOSE_RE.test(n.value))
	if (closeIndex === -1) return openIndex + 1
	const heading = headingForSummary(summaryText(open.value))
	const middle = children.slice(openIndex + 1, closeIndex)
	children.splice(openIndex, closeIndex - openIndex + 1, heading, ...middle)
	return openIndex + 1
}

// Collapse an inline <a href=…>…</a> span (sitting as siblings inside a
// phrasing parent) into a single Link node. Returns the new scan index.
const rewriteAnchorAt = (parent: PhrasingParent, openIndex: number): number => {
	const open = parent.children[openIndex]!
	if (open.type !== "html") return openIndex + 1
	const openMatch = open.value.match(A_OPEN_RE)
	if (!openMatch) return openIndex + 1
	const href = parseAttributes(openMatch[1] ?? "").get("href")
	if (!href) return openIndex + 1
	const closeIndex = findSibling(parent.children, openIndex, (n) => n.type === "html" && A_CLOSE_RE.test(n.value))
	if (closeIndex === -1) return openIndex + 1
	const labelChildren = parent.children.slice(openIndex + 1, closeIndex)
	const linkNode: Link = { type: "link", url: href, children: labelChildren }
	parent.children.splice(openIndex, closeIndex - openIndex + 1, linkNode)
	return openIndex + 1
}

// Build the Link node for a single ref match, or null if the match should be
// kept as-is (e.g. `#NNN` when we don't know the repository).
const linkForRefMatch = (match: RegExpMatchArray, repository: string | null): Link | null => {
	const [, crossOwner, crossRepo, crossNumber, issueNumber, user] = match
	if (crossOwner && crossRepo && crossNumber) {
		const label = `${crossOwner}/${crossRepo}#${crossNumber}`
		return { type: "link", url: `https://github.com/${crossOwner}/${crossRepo}/issues/${crossNumber}`, children: [{ type: "text", value: label }] }
	}
	if (issueNumber) {
		if (!repository) return null
		const number = Number(issueNumber)
		return { type: "link", url: issueReferenceUrl(repository, number), children: [{ type: "text", value: `#${number}` }] }
	}
	if (user) {
		return { type: "link", url: `https://github.com/${user}`, children: [{ type: "text", value: `@${user}` }] }
	}
	return null
}

// Split a text node into PhrasingContent for every recognized ref (#NNN,
// @user). Returns the replacement array, or null if no refs fired.
const splitTextOnRefs = (text: string, repository: string | null): PhrasingContent[] | null => {
	const replacements: PhrasingContent[] = []
	let cursor = 0
	for (const match of text.matchAll(REF_RE)) {
		const link = linkForRefMatch(match, repository)
		if (!link) continue
		const start = match.index ?? 0
		if (start > cursor) replacements.push({ type: "text", value: text.slice(cursor, start) })
		replacements.push(link)
		cursor = start + match[0].length
	}
	if (replacements.length === 0) return null
	if (cursor < text.length) replacements.push({ type: "text", value: text.slice(cursor) })
	return replacements
}

export const preprocessMarkdownBody = (body: string, ctx: PreprocessContext = {}): string => {
	const tree = fromMarkdown(body, {
		extensions: [gfm()],
		mdastExtensions: [gfmFromMarkdown()],
	})

	// Pass 0: GFM alerts (`> [!NOTE]\n> body`). mdast doesn't recognize them
	// natively, so the marker arrives as literal `[!NOTE]` text inside the
	// blockquote's first paragraph. Replace with a `strong` node so the
	// serializer doesn't escape the brackets.
	visit(tree, "blockquote", (node) => {
		const paragraph = node.children[0]
		if (paragraph?.type !== "paragraph") return
		const first = paragraph.children[0]
		if (first?.type !== "text") return
		const match = first.value.match(ALERT_RE)
		if (!match) return
		const kind = match[1]!
		const rest = first.value.slice(match[0].length)
		const replacements: PhrasingContent[] = [{ type: "strong", children: [{ type: "text", value: kind }] }]
		if (rest.length > 0) replacements.push({ type: "text", value: rest })
		paragraph.children.splice(0, 1, ...replacements)
	})

	// Pass 1: paired <details>…</details> at block level.
	visit(tree, "html", (node, index, parent) => {
		if (!parent || index === undefined || !isBlockHtmlParent(parent)) return
		if (!DETAILS_OPEN_RE.test(node.value)) return
		const nextIndex = rewriteDetailsAt(parent.children, index)
		return [SKIP, nextIndex]
	})

	// Pass 1b: paired <a href>…</a> inside phrasing parents.
	visit(tree, "html", (node, index, parent) => {
		if (!parent || index === undefined) return
		if (!isPhrasingParent(parent)) return
		if (!A_OPEN_RE.test(node.value)) return
		const nextIndex = rewriteAnchorAt(parent, index)
		return [SKIP, nextIndex]
	})

	// Pass 2: inline / leaf html cleanup.
	visit(tree, "html", (node, index, parent) => {
		if (!parent || index === undefined) return

		// Drop HTML comments anywhere. Inline comments leave a whitespace seam
		// between their flanking text siblings — merge the seam to avoid
		// `&#x20;` leaking into the serialized output.
		if (HTML_COMMENT_RE.test(node.value)) {
			parent.children.splice(index, 1)
			if (isPhrasingParent(parent)) cleanWhitespaceAt(parent, index)
			return [SKIP, index]
		}

		// <br> only makes sense inside a phrasing parent.
		if (BR_RE.test(node.value) && isPhrasingParent(parent)) {
			parent.children.splice(index, 1, { type: "break" })
			return [SKIP, index + 1]
		}

		// <img …> becomes a markdown image. Inline parents take the image
		// directly; block parents wrap it in a paragraph so the tree stays
		// well-formed.
		const image = imageNodeFromHtml(node.value)
		if (image) {
			if (isPhrasingParent(parent)) {
				parent.children.splice(index, 1, image)
				return [SKIP, index + 1]
			}
			if (isBlockHtmlParent(parent)) {
				const wrapped: Paragraph = { type: "paragraph", children: [image] }
				parent.children.splice(index, 1, wrapped)
				return [SKIP, index + 1]
			}
		}

		// Catch-all: drop any remaining tag-shaped html node. Bare opens /
		// closes / self-closes (`<sub>`, `</sub>`, `<picture>`, …) are removed
		// entirely; block-level chunks that mix tags and text get their tags
		// stripped and the remainder kept as a paragraph.
		if (BARE_TAG_RE.test(node.value)) {
			parent.children.splice(index, 1)
			return [SKIP, index]
		}
		if (isBlockHtmlParent(parent)) {
			const stripped = node.value.replace(TAG_RE, "").trim()
			if (stripped.length === 0) {
				parent.children.splice(index, 1)
				return [SKIP, index]
			}
			const paragraph: Paragraph = { type: "paragraph", children: [{ type: "text", value: stripped }] }
			parent.children.splice(index, 1, paragraph)
			return [SKIP, index + 1]
		}
	})

	// Pass 3: link bare `#NNN` and `@user` references. Skips text already
	// inside a markdown link to avoid double-wrapping. `#NNN` is only linked
	// when a repository is supplied; `@user` always.
	const repository = ctx.repository ?? null
	visit(tree, "text", (node, index, parent) => {
		if (!parent || index === undefined) return
		if (parent.type === "link" || parent.type === "linkReference") return
		if (!isPhrasingParent(parent)) return
		const replacements = splitTextOnRefs(node.value, repository)
		if (!replacements) return
		parent.children.splice(index, 1, ...replacements)
		return [SKIP, index + replacements.length]
	})

	return toMarkdown(tree, { extensions: [gfmToMarkdown()] }).trimEnd()
}
