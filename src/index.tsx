#!/usr/bin/env bun

import { addDefaultParsers, createCliRenderer } from "@opentui/core"
import { createRoot, useRenderer, useTerminalDimensions } from "@opentui/react"
import { Effect } from "effect"
import { appendFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, resolve } from "node:path"
import { useEffect, useState } from "react"
import ghuiMarkdownHighlights from "./assets/markdown-highlights.scm" with { type: "file" }
import { errorMessage } from "./errors.js"
import { createSystemThemeReloader, type SystemThemeReloadEvent } from "./systemThemeReload.js"
import { loadStoredSystemThemeAutoReload } from "./themeStore.js"
import { colors, setSystemThemeColors } from "./ui/colors.js"
import { LoadingLogoPane } from "./ui/LoadingLogo.js"
import { SPINNER_INTERVAL_MS } from "./ui/spinner.js"

process.env.OTUI_USE_ALTERNATE_SCREEN = "true"

// Resolve opentui's own markdown assets (wasm + injection query) so we can
// reuse them while overriding only the highlights file.
const opentuiPackageRoot = dirname(createRequire(import.meta.url).resolve("@opentui/core"))
const opentuiMarkdownAssets = resolve(opentuiPackageRoot, "assets", "markdown")

const addGhUiParsers = () =>
	addDefaultParsers([
		{
			filetype: "bash",
			aliases: ["sh", "shell", "zsh", "ksh"],
			wasm: "https://github.com/tree-sitter/tree-sitter-bash/releases/download/v0.25.1/tree-sitter-bash.wasm",
			queries: {
				highlights: ["https://raw.githubusercontent.com/tree-sitter/tree-sitter-bash/v0.25.1/queries/highlights.scm"],
			},
		},
		// Override the bundled markdown parser with our patched highlights:
		// list markers → •, task markers → ☐/☑. The wasm and injections.scm
		// stay opentui's; only the highlight queries change.
		{
			filetype: "markdown",
			wasm: resolve(opentuiMarkdownAssets, "tree-sitter-markdown.wasm"),
			queries: {
				highlights: [ghuiMarkdownHighlights],
				injections: [resolve(opentuiMarkdownAssets, "injections.scm")],
			},
			injectionMapping: {
				nodeTypes: {
					inline: "markdown_inline",
					pipe_table_cell: "markdown_inline",
				},
				infoStringMap: {
					javascript: "javascript",
					js: "javascript",
					jsx: "javascript",
					javascriptreact: "javascript",
					typescript: "typescript",
					ts: "typescript",
					tsx: "typescript",
					typescriptreact: "typescript",
					markdown: "markdown",
					md: "markdown",
				},
			},
		},
	])

const FOCUS_REPORTING_ENABLE = "\x1b[?1004h"
const FOCUS_REPORTING_DISABLE = "\x1b[?1004l"
const FULL_SCREEN_REPAINT = "\x1b[2J\x1b[3J\x1b[H"

type AppBundle = {
	readonly RegistryProvider: (typeof import("@effect/atom-react"))["RegistryProvider"]
	readonly App: (typeof import("./App.js"))["App"]
}

let notifySystemThemeReload = () => {}

const SYSTEM_THEME_READ_TIMEOUT_MS = 500
const SYSTEM_THEME_DEBUG_LOG_PATH = process.env.GHUI_DEBUG_THEME_RELOAD_LOG ?? null

const logReloadEvent = (event: SystemThemeReloadEvent) => {
	if (SYSTEM_THEME_DEBUG_LOG_PATH === null) return
	const line = `${new Date().toISOString()} ${JSON.stringify(event)}\n`
	void appendFile(SYSTEM_THEME_DEBUG_LOG_PATH, line).catch(() => {})
}

const StartupLogo = ({ hint }: { readonly hint: string }) => {
	const startupRenderer = useRenderer()
	const { width, height } = useTerminalDimensions()
	const [frame, setFrame] = useState(0)

	useEffect(() => {
		startupRenderer.setBackgroundColor(colors.background)
	}, [startupRenderer])

	useEffect(() => {
		const interval = globalThis.setInterval(() => setFrame((current) => current + 1), SPINNER_INTERVAL_MS)
		return () => globalThis.clearInterval(interval)
	}, [])

	return (
		<box width={width} height={height} flexDirection="column" backgroundColor={colors.background}>
			<LoadingLogoPane content={{ hint }} width={width} height={height} frame={frame} />
		</box>
	)
}

const renderer = await createCliRenderer({
	exitOnCtrlC: false,
	screenMode: "alternate-screen",
	externalOutputMode: "passthrough",
	onDestroy: () => {
		process.stdout.write(FOCUS_REPORTING_DISABLE)
		process.exit(0)
	},
})

const systemThemeReloader = createSystemThemeReloader({
	readPalette: (timeoutMs) => {
		renderer.clearPaletteCache()
		return renderer.getPalette({ timeout: timeoutMs, size: 16 })
	},
	applyColors: (terminalColors) => {
		setSystemThemeColors(terminalColors)
		renderer.setBackgroundColor(colors.background)
	},
	notify: () => notifySystemThemeReload(),
	isAutoReloadEnabled: () => Effect.runPromise(loadStoredSystemThemeAutoReload),
	setTimer: (fn, ms) => globalThis.setTimeout(fn, ms),
	clearTimer: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
	delay: (ms) => new Promise<void>((resolve) => globalThis.setTimeout(resolve, ms)),
	config: { readTimeoutMs: SYSTEM_THEME_READ_TIMEOUT_MS },
	onEvent: logReloadEvent,
})

void systemThemeReloader.primeBaseline().catch(() => {})

process.on("SIGUSR2", () => {
	systemThemeReloader.requestReload()
})

const Bootstrap = () => {
	const [appBundle, setAppBundle] = useState<AppBundle | null>(null)
	const [bootHint, setBootHint] = useState("Starting ghui")
	const [systemThemeGeneration, setSystemThemeGeneration] = useState(0)

	useEffect(() => {
		let cancelled = false
		notifySystemThemeReload = () => setSystemThemeGeneration((current) => current + 1)
		const timer = globalThis.setTimeout(() => {
			setBootHint("Registering syntax parsers")
			addGhUiParsers()

			setBootHint("Loading ghui app")
			void Promise.all([import("@effect/atom-react"), import("./App.js")]).then(
				([{ RegistryProvider }, { App }]) => {
					if (cancelled) return
					setBootHint("Mounting ghui app")
					setAppBundle({ RegistryProvider, App })
				},
				(error) => {
					if (cancelled) return
					setBootHint(errorMessage(error))
				},
			)
		}, 0)

		return () => {
			cancelled = true
			notifySystemThemeReload = () => {}
			globalThis.clearTimeout(timer)
		}
	}, [])

	if (appBundle) {
		const { RegistryProvider, App } = appBundle
		return (
			<RegistryProvider>
				<App systemThemeGeneration={systemThemeGeneration} />
			</RegistryProvider>
		)
	}

	return <StartupLogo hint={bootHint} />
}

process.stdout.write(FOCUS_REPORTING_ENABLE)
if (process.env.GHUI_FORCE_FULL_REPAINT_ON_START === "1") {
	process.stdout.write(FULL_SCREEN_REPAINT)
	renderer.requestRender()
}
globalThis.setTimeout(() => {
	if (process.platform !== "win32") process.kill(process.pid, "SIGWINCH")
	renderer.requestRender()
}, 0)

createRoot(renderer).render(<Bootstrap />)
