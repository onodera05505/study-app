export type ExplanationChoice = { label: string; term: string | null; note: string }

export type Explanation = { correctReason: string; choices: ExplanationChoice[] }

export type ExplanationColumns = {
  explCorrectReason: string | null
  explChoicesJson: string | null
}

export function explanationOf(row: ExplanationColumns): Explanation | null {
  if (!row.explCorrectReason || !row.explChoicesJson) return null
  try {
    const choices = JSON.parse(row.explChoicesJson)
    if (!Array.isArray(choices)) return null
    return { correctReason: row.explCorrectReason, choices }
  } catch {
    return null
  }
}
