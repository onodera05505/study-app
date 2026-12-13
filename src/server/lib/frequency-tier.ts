export const FREQUENCY_TIER_FLOORS = [1, 2, 3] as const

export type FrequencyTier = 1 | 2 | 3

export function frequencyTierOf(questionCount: number, roadmap: boolean): FrequencyTier | null {
  if (roadmap) return null
  let tier: FrequencyTier | null = null
  FREQUENCY_TIER_FLOORS.forEach((floor, i) => {
    if (questionCount >= floor) tier = (i + 1) as FrequencyTier
  })
  return tier
}
