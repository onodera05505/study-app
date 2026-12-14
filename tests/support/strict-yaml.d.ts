declare module '*/.harness/tools/_shared/strict-yaml.mjs' {
  export function parseStrictYaml(
    text: string,
    opts?: { lenient?: boolean },
  ): { root: unknown; problems: { line: number; msg: string }[] }
}
