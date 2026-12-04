/** Loader check: 2026-11-12 preregistration JSON matches catalogs on disk. No model calls. */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { loadTaskCatalog } from '../../task-suite/src/catalog.ts'
import { splitTaskCatalog } from '../../task-suite/src/partitions.ts'
import { preregistrationManifestDigest } from '../src/conditions.ts'

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../')
const preregPath = join(workspace, 'alaira/archivo/planificacion/evidencias/G4-preregistration-2026-11-12.json')

it('binds the 2026-11-12 JSON digest to the pilot catalog on disk', () => {
  const prereg = JSON.parse(readFileSync(preregPath, 'utf8')) as {
    catalog: { directory: string; hash: string }
    partitionSeed: string
    splitsHash: string
    pilot: {
      preregistrationManifest: {
        r: number
        K: number
        T: number
        rho: number
        partitionSizes: { nIn: number; nHo: number; nSl: number }
        seed: string
        splitsHash: string
      }
      preregistrationManifestDigest: string
    }
    confirmatory: {
      directory: string
      catalogHash: string
      preregistrationManifest: {
        partitionSizes: { nIn: number; nHo: number; nSl: number }
        seed: string
        splitsHash: string
        r: number
        K: number
        T: number
        rho: number
      }
      preregistrationManifestDigest: string
    }
    proposerSeeds: string[]
    conditions: { id: string }[]
  }

  const pilotDir = join(workspace, prereg.catalog.directory.replace(/^deepseek-harness\//, ''))
  const catalog = loadTaskCatalog(pilotDir)
  expect(catalog.hash).toBe(prereg.catalog.hash)
  expect(catalog.list()).toHaveLength(6)

  const split = splitTaskCatalog(catalog, { seed: prereg.partitionSeed })
  expect(split.splitsHash).toBe(prereg.splitsHash)
  expect(split.heldIn.tasks).toHaveLength(prereg.pilot.preregistrationManifest.partitionSizes.nIn)
  expect(split.heldOut.tasks).toHaveLength(prereg.pilot.preregistrationManifest.partitionSizes.nHo)
  expect(split.sealed.tasks).toHaveLength(prereg.pilot.preregistrationManifest.partitionSizes.nSl)

  const digest = preregistrationManifestDigest(prereg.pilot.preregistrationManifest)
  expect(digest).toBe(prereg.pilot.preregistrationManifestDigest)
  expect(digest).toBe('c62bfd8863a8226415fabc7aaf5076d1a820edddd20b447a2894e46414627736')

  const confirmatory = loadTaskCatalog(join(workspace, prereg.confirmatory.directory.replace(/^deepseek-harness\//, '')))
  expect(confirmatory.hash).toBe(prereg.confirmatory.catalogHash)
  expect(confirmatory.list()).toHaveLength(16)
  expect(preregistrationManifestDigest(prereg.confirmatory.preregistrationManifest))
    .toBe(prereg.confirmatory.preregistrationManifestDigest)

  expect(prereg.proposerSeeds).toHaveLength(3)
  expect(prereg.conditions.map(row => row.id)).toEqual(['C0', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'])
})
