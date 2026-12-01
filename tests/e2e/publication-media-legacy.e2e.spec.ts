import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, test, type APIRequestContext } from '@playwright/test'
import type { PostgresAdapter } from '@payloadcms/db-postgres'
import { getPayload, type Payload, type TypedUser } from 'payload'
import sharp from 'sharp'
import config from '../../src/payload.config.js'
import { withPublicationServiceContext } from '../../src/access/publication.js'

const serverURL = 'http://localhost:3000'
const suffix = `${Date.now()}`
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

let payload: Payload
let editor: TypedUser
let legacyNewsID: number
let draftOnlyNewsID: number
let legacyMediaID: number
let draftOnlyMediaID: number
let englishRegistryID: number | undefined
let legacyFilename: string
let legacyThumbnailFilename: string
let draftOnlyFilename: string
let draftOnlyThumbnailFilename: string
let fixtureDirectory: string
let homeSnapshot:
  | {
      id: number
      hero_title: string | null
      hero_summary: string | null
      hero_image_id: number | null
      seo_title: string | null
      seo_description: string | null
      seo_image_id: number | null
      _status: string
    }
  | undefined
let homeWasCreated = false
let arabicHomeRegistryID: number | undefined
let englishHomeRegistryID: number | undefined

const isPostgresAdapter = (database: unknown): database is PostgresAdapter =>
  typeof database === 'object' &&
  database !== null &&
  'sessions' in database &&
  typeof database.sessions === 'object' &&
  database.sessions !== null

const getPostgresPool = () => {
  const database = payload.db
  if (!isPostgresAdapter(database)) {
    throw new Error('Legacy media compatibility tests require PostgreSQL.')
  }
  return database.pool
}

const expectPublicFileStatus = async (
  request: APIRequestContext,
  filename: string,
  expectedStatus: number,
) => {
  const response = await request.get(`${serverURL}/api/media/file/${filename}`)
  expect(response.status(), filename).toBe(expectedStatus)
  if (expectedStatus === 200) {
    expect(response.headers()['content-type']).toContain('image/png')
    expect((await response.body()).subarray(0, 8)).toEqual(pngSignature)
  }
}

const isMediaListedPublicly = async (request: APIRequestContext, mediaID: number) => {
  const response = await request.get(`${serverURL}/api/media?limit=1000`)
  if (response.status() === 403) return false
  expect(response.status()).toBe(200)
  const result = (await response.json()) as { docs: Array<{ id: number }> }
  return result.docs.some(({ id }) => id === mediaID)
}

test.describe.serial('B5 legacy English media HTTP access with localization', () => {
  test.beforeAll(async () => {
    payload = await getPayload({ config: await config })
    editor = await payload.create({
      collection: 'users',
      data: {
        email: `legacy-media-${suffix}@example.test`,
        password: `legacy-media-password-${suffix}`,
        role: 'editor',
        isActive: true,
      },
      overrideAccess: true,
    })

    fixtureDirectory = await mkdtemp(path.join(os.tmpdir(), `xct-legacy-media-${suffix}-`))
    const sourcePath = path.join(fixtureDirectory, 'legacy.png')
    await sharp({
      create: {
        width: 640,
        height: 480,
        channels: 3,
        background: { r: 80, g: 120, b: 200 },
      },
    })
      .png()
      .toFile(sourcePath)

    const legacyMedia = await payload.create({
      collection: 'media',
      data: { alt: 'Legacy English media' },
      filePath: sourcePath,
      locale: 'en',
      user: editor,
      overrideAccess: true,
    })
    legacyMediaID = legacyMedia.id
    legacyFilename = legacyMedia.filename ?? ''
    legacyThumbnailFilename = legacyMedia.sizes?.thumbnail?.filename ?? ''
    expect(legacyFilename).toBeTruthy()
    expect(legacyThumbnailFilename).toBeTruthy()

    const pool = getPostgresPool()
    const idResult = await pool.query<{ id: number }>(
      `SELECT nextval(pg_get_serial_sequence('"public"."news"', 'id'))::int AS id`,
    )
    legacyNewsID = idResult.rows[0]!.id
    await pool.query(
      `INSERT INTO "public"."news"
        ("id", "title", "slug", "summary", "category", "cover_id", "author_id", "_status")
       VALUES ($1, $2, $3, $4, 'update', $5, $6, 'published')`,
      [
        legacyNewsID,
        `Legacy English ${suffix}`,
        `legacy-english-${suffix}`,
        'Legacy B5 published content',
        legacyMediaID,
        editor.id,
      ],
    )

    let homeResult = await pool.query(
      `SELECT "id", "hero_title", "hero_summary", "hero_image_id", "seo_title",
              "seo_description", "seo_image_id", "_status"
       FROM "public"."home" ORDER BY "id" LIMIT 1`,
    )
    if (homeResult.rows.length === 0) {
      homeWasCreated = true
      homeResult = await pool.query(
        `INSERT INTO "public"."home" ("_status", "created_at", "updated_at")
         VALUES ('published', now(), now())
         RETURNING "id", "hero_title", "hero_summary", "hero_image_id", "seo_title",
                   "seo_description", "seo_image_id", "_status"`,
      )
    }
    expect(homeResult.rows).toHaveLength(1)
    homeSnapshot = homeResult.rows[0]
    const homeRegistryResult = await pool.query(
      `SELECT "id" FROM "public"."publication_registry"
       WHERE "collection" = 'home' AND "document_i_d" = 'home'`,
    )
    expect(homeRegistryResult.rows).toHaveLength(0)
  })

  test.afterAll(async () => {
    if (!payload) return

    if (draftOnlyNewsID) {
      await payload.delete({
        collection: 'news',
        id: draftOnlyNewsID,
        context: withPublicationServiceContext(),
        overrideAccess: true,
      })
    }
    if (englishRegistryID) {
      await payload.delete({
        collection: 'publication-registry',
        id: englishRegistryID,
        context: withPublicationServiceContext(),
        overrideAccess: true,
      })
    }
    if (legacyNewsID) {
      await payload.delete({
        collection: 'news',
        id: legacyNewsID,
        context: withPublicationServiceContext(),
        overrideAccess: true,
      })
    }
    for (const id of [arabicHomeRegistryID, englishHomeRegistryID]) {
      if (id) {
        await payload.delete({
          collection: 'publication-registry',
          id,
          context: withPublicationServiceContext(),
          overrideAccess: true,
        })
      }
    }
    if (homeSnapshot) {
      if (homeWasCreated) {
        await getPostgresPool().query(`DELETE FROM "public"."home" WHERE "id" = $1`, [
          homeSnapshot.id,
        ])
      } else {
        await getPostgresPool().query(
          `UPDATE "public"."home"
           SET "hero_title" = $1, "hero_summary" = $2, "hero_image_id" = $3,
               "seo_title" = $4, "seo_description" = $5, "seo_image_id" = $6,
               "_status" = $7
           WHERE "id" = $8`,
          [
            homeSnapshot.hero_title,
            homeSnapshot.hero_summary,
            homeSnapshot.hero_image_id,
            homeSnapshot.seo_title,
            homeSnapshot.seo_description,
            homeSnapshot.seo_image_id,
            homeSnapshot._status,
            homeSnapshot.id,
          ],
        )
      }
    }
    for (const id of [legacyMediaID, draftOnlyMediaID]) {
      if (id) {
        await payload.delete({
          collection: 'media',
          id,
          user: editor,
          overrideAccess: true,
        })
      }
    }
    if (editor) {
      await payload.delete({ collection: 'users', id: editor.id, overrideAccess: true })
    }
    if (fixtureDirectory) {
      await rm(fixtureDirectory, { force: true, recursive: true })
    }
    await payload.destroy()
  })

  test('serves or denies original and thumbnail files according to published B5 references', async ({
    request,
  }) => {
    const pool = getPostgresPool()
    const originalLegacyRow = await pool.query(
      `SELECT "title", "slug", "summary", "cover_id", "_status"
       FROM "public"."news" WHERE "id" = $1`,
      [legacyNewsID],
    )

    await payload.update({
      collection: 'news',
      id: legacyNewsID,
      data: {
        title: `مسودة عربية ${suffix}`,
        slug: `legacy-arabic-draft-${suffix}`,
        summary: 'مسودة عربية غير منشورة',
      },
      draft: true,
      locale: 'ar',
      user: editor,
      overrideAccess: false,
    })

    const afterArabicDraft = await pool.query(
      `SELECT "title", "slug", "summary", "cover_id", "_status"
       FROM "public"."news" WHERE "id" = $1`,
      [legacyNewsID],
    )
    expect(afterArabicDraft.rows).toEqual(originalLegacyRow.rows)

    await expectPublicFileStatus(request, legacyFilename, 200)
    await expectPublicFileStatus(request, legacyThumbnailFilename, 200)
    expect(await isMediaListedPublicly(request, legacyMediaID)).toBe(true)

    const draftOnlyMedia = await payload.create({
      collection: 'media',
      data: { alt: 'Arabic draft only media' },
      filePath: path.join(fixtureDirectory, 'legacy.png'),
      locale: 'en',
      user: editor,
      overrideAccess: true,
    })
    draftOnlyMediaID = draftOnlyMedia.id
    draftOnlyFilename = draftOnlyMedia.filename ?? ''
    draftOnlyThumbnailFilename = draftOnlyMedia.sizes?.thumbnail?.filename ?? ''
    expect(draftOnlyFilename).toBeTruthy()
    expect(draftOnlyThumbnailFilename).toBeTruthy()
    const draftOnlyNews = await payload.create({
      collection: 'news',
      data: {
        title: `مسودة مستقلة ${suffix}`,
        slug: `arabic-draft-only-${suffix}`,
        summary: 'Arabic draft only',
        category: 'update',
        author: editor.id,
        cover: draftOnlyMediaID,
      },
      draft: true,
      locale: 'ar',
      user: editor,
      overrideAccess: false,
    })
    draftOnlyNewsID = draftOnlyNews.id

    await expectPublicFileStatus(request, draftOnlyFilename, 403)
    await expectPublicFileStatus(request, draftOnlyThumbnailFilename, 403)
    expect(await isMediaListedPublicly(request, draftOnlyMediaID)).toBe(false)

    const englishRegistry = await payload.create({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      data: {
        collection: 'news',
        documentID: String(legacyNewsID),
        locale: 'en',
      },
      overrideAccess: true,
    })
    englishRegistryID = englishRegistry.id
    await expectPublicFileStatus(request, legacyFilename, 403)
    await expectPublicFileStatus(request, legacyThumbnailFilename, 403)
    expect(await isMediaListedPublicly(request, legacyMediaID)).toBe(false)

    await payload.delete({
      collection: 'publication-registry',
      id: englishRegistryID,
      context: withPublicationServiceContext(),
      overrideAccess: true,
    })
    englishRegistryID = undefined
    await expectPublicFileStatus(request, legacyFilename, 200)
    await expectPublicFileStatus(request, legacyThumbnailFilename, 200)
    expect(await isMediaListedPublicly(request, legacyMediaID)).toBe(true)

    await pool.query(`UPDATE "public"."news" SET "_status" = 'draft' WHERE "id" = $1`, [
      legacyNewsID,
    ])
    await expectPublicFileStatus(request, legacyFilename, 403)
    await expectPublicFileStatus(request, legacyThumbnailFilename, 403)
    expect(await isMediaListedPublicly(request, legacyMediaID)).toBe(false)
  })

  test('keeps legacy Home media available with only an Arabic registry row', async ({
    request,
  }) => {
    const pool = getPostgresPool()
    await pool.query(
      `UPDATE "public"."home"
       SET "hero_title" = $1, "hero_summary" = $2, "hero_image_id" = $3,
           "_status" = 'published'
       WHERE "id" = $4`,
      [`Legacy Home ${suffix}`, 'Legacy Home media fixture', legacyMediaID, homeSnapshot!.id],
    )
    const arabicHomeRegistry = await payload.create({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      data: {
        collection: 'home',
        documentID: 'home',
        locale: 'ar',
      },
      overrideAccess: true,
    })
    arabicHomeRegistryID = arabicHomeRegistry.id

    await expectPublicFileStatus(request, legacyFilename, 200)
    await expectPublicFileStatus(request, legacyThumbnailFilename, 200)
    expect(await isMediaListedPublicly(request, legacyMediaID)).toBe(true)

    const englishHomeRegistry = await payload.create({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      data: {
        collection: 'home',
        documentID: 'home',
        locale: 'en',
      },
      overrideAccess: true,
    })
    englishHomeRegistryID = englishHomeRegistry.id
    await expectPublicFileStatus(request, legacyFilename, 403)
    await expectPublicFileStatus(request, legacyThumbnailFilename, 403)
    expect(await isMediaListedPublicly(request, legacyMediaID)).toBe(false)

    await payload.delete({
      collection: 'publication-registry',
      id: englishHomeRegistryID,
      context: withPublicationServiceContext(),
      overrideAccess: true,
    })
    englishHomeRegistryID = undefined
  })
})
