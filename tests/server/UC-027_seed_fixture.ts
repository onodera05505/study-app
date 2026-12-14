import { copyFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const seedOf = (root: string, learning: string) => join(root, 'data', learning, 'seed.sql')

export const readSeed = (root: string, learning: string): Promise<string> => readFile(seedOf(root, learning), 'utf8')

export const copySeed = (root: string, from: string, to: string): Promise<void> => copyFile(seedOf(root, from), seedOf(root, to))
