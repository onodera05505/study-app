const KEY_BREAK = /，(?=[^，／：]{1,14}：)/

const MIN_LEN = 30

export function formatChoice(v: string): string[] {
  if (v.includes('／') && v.includes('：')) {
    const lines = v
      .split('／')
      .map((s) => s.trim())
      .filter((s) => s)
    if (lines.length >= 2) return lines
  }

  if (v.length > MIN_LEN && KEY_BREAK.test(v)) {
    const lines = v
      .split(KEY_BREAK)
      .map((s) => s.trim())
      .filter((s) => s)
    if (lines.length >= 2 && lines.every((s) => s.includes('：'))) return lines
  }

  return [v]
}
