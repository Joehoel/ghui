; Query from: https://raw.githubusercontent.com/nvim-treesitter/nvim-treesitter/refs/heads/master/queries/markdown/highlights.scm
;From MDeiml/tree-sitter-markdown & Helix
(setext_heading
  (paragraph) @markup.heading.1
  (setext_h1_underline) @markup.heading.1)

(setext_heading
  (paragraph) @markup.heading.2
  (setext_h2_underline) @markup.heading.2)

; Capture the entire heading node first based on the marker it contains
((atx_heading (atx_h1_marker)) @markup.heading.1
  (#set! priority 90))

((atx_heading (atx_h2_marker)) @markup.heading.2
  (#set! priority 90))

((atx_heading (atx_h3_marker)) @markup.heading.3
  (#set! priority 90))

((atx_heading (atx_h4_marker)) @markup.heading.4
  (#set! priority 90))

((atx_heading (atx_h5_marker)) @markup.heading.5
  (#set! priority 90))

((atx_heading (atx_h6_marker)) @markup.heading.6
  (#set! priority 90))

; Then capture and conceal just the markers (they don't need special styling)
(atx_heading
  (atx_h1_marker) @conceal
  (#set! conceal ""))

(atx_heading
  (atx_h2_marker) @conceal
  (#set! conceal ""))

(atx_heading
  (atx_h3_marker) @conceal
  (#set! conceal ""))

(atx_heading
  (atx_h4_marker) @conceal
  (#set! conceal ""))

(atx_heading
  (atx_h5_marker) @conceal
  (#set! conceal ""))

(atx_heading
  (atx_h6_marker) @conceal
  (#set! conceal ""))

(info_string) @label

(pipe_table_header
  (pipe_table_cell) @markup.heading)

(pipe_table_header
  "|" @punctuation.special)

(pipe_table_row
  "|" @punctuation.special)

(pipe_table_delimiter_row
  "|" @punctuation.special)

(pipe_table_delimiter_cell) @punctuation.special

; Code blocks (conceal backticks and language annotation)
(indented_code_block) @markup.raw.block

((fenced_code_block) @markup.raw.block
  (#set! priority 90))

(fenced_code_block
  (fenced_code_block_delimiter) @markup.raw.block
  (#set! conceal "")
  (#set! conceal_lines ""))

(fenced_code_block
  (info_string
    (language) @label
    (#set! conceal "")
    (#set! conceal_lines "")))

(link_destination) @markup.link.url

[
  (link_title)
  (link_label)
] @markup.link.label

((link_label)
  .
  ":" @punctuation.delimiter)

[
  (list_marker_plus)
  (list_marker_minus)
  (list_marker_star)
  (list_marker_dot)
  (list_marker_parenthesis)
] @markup.list

; ghui patch: when a list item also carries a task-list marker, hide the
; surrounding bullet so the row reads as `☐ task` instead of `• ☐ task`.
; This rule must come BEFORE the generic bullet conceal — opentui ignores
; `#set! priority` directives, so file order is what decides which conceal
; wins when both capture the same list_marker node.
((list_item
  [(list_marker_plus) (list_marker_star) (list_marker_minus)] @hidden
  [(task_list_marker_unchecked) (task_list_marker_checked)])
  (#set! conceal ""))

; ghui patch: replace ASCII list markers with a unicode bullet plus a single
; space. The bundled parser emits `list_marker_*` as the marker character
; PLUS its trailing space (e.g. `"- "`), so concealing with `"• "` keeps
; the post-marker spacing intact.
([(list_marker_plus) (list_marker_star) (list_marker_minus)]
  @punctuation.special
  (#set! conceal "• "))

(thematic_break) @punctuation.special

; ghui patch: replace `[ ]` / `[x]` task-list markers with checkbox glyphs.
; The parser emits these as the bracketed text only (no trailing space), so
; the conceal is just the glyph — the source space between `[ ]` and the
; item content remains as the divider.
((task_list_marker_unchecked)
  @markup.list.unchecked
  (#set! conceal "☐"))

((task_list_marker_checked)
  @markup.list.checked
  (#set! conceal "☑"))

((block_quote) @markup.quote
  (#set! priority 90))

([
  (plus_metadata)
  (minus_metadata)
] @keyword.directive
  (#set! priority 90))

[
  (block_continuation)
  (block_quote_marker)
] @punctuation.special

(backslash_escape) @string.escape

(inline) @spell
