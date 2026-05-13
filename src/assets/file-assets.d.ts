// Type-only declaration for Bun's `with { type: "file" }` imports of
// non-script assets. At runtime each import resolves to an absolute path
// string pointing at the file in the bundled output.
declare module "*.scm" {
	const path: string
	export default path
}
