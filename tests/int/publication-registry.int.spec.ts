// @vitest-environment node

import { createLocalReq, getPayload, type Payload, type TypedUser } from 'payload'
import type { PostgresAdapter } from '@payloadcms/db-postgres'
import config from '@/payload.config'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdir, rm } from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import sharp from 'sharp'
import { publishContentLocale, unpublishContentLocale } from '@/access/publicationService'
import { withPublicationServiceContext } from '@/access/publication'
import { readMedia } from '@/access/media'

describe('XCT publication registry', () => {
  let payload: Payload
  let editor: TypedUser
  let documentID: number
  let protectedDocumentID: number
  let rollbackDocumentID: number
  let mediaDocumentID: number
  let legacyDocumentID: number
  let arabicDraftDocumentID: number
  let inactiveUserID: number
  const suffix = Date.now()
  const mediaIDs: number[] = []
  const mediaDirectory = `/tmp/xct-c03-media-${suffix}`
  const email = `publication-${suffix}@example.test`
  const slugEN = `publication-en-${suffix}`
  const slugAR = `publication-ar-${suffix}`

  beforeAll(async () => {
    const payloadConfig = await config
    const mediaCollection = payloadConfig.collections.find(({ slug }) => slug === 'media')
    if (mediaCollection?.slug === 'media' && mediaCollection.upload) {
      mediaCollection.upload.staticDir = mediaDirectory
    }
    await mkdir(mediaDirectory, { recursive: true })
    payload = await getPayload({ config: payloadConfig })
    editor = await payload.create({
      collection: 'users',
      data: { email, password: 'test-password', role: 'editor', isActive: true },
      overrideAccess: true,
    })
  })

  afterAll(async () => {
    if (!payload) return
    if (documentID) {
      await payload.delete({
        collection: 'news',
        id: documentID,
        context: withPublicationServiceContext(),
        overrideAccess: true,
      })
      await payload.delete({
        collection: 'publication-registry',
        context: withPublicationServiceContext(),
        where: { documentID: { equals: String(documentID) } },
        overrideAccess: true,
      })
    }
    if (protectedDocumentID) {
      await payload.delete({
        collection: 'news',
        id: protectedDocumentID,
        context: withPublicationServiceContext(),
        overrideAccess: true,
      })
      await payload.delete({
        collection: 'publication-registry',
        context: withPublicationServiceContext(),
        where: { documentID: { equals: String(protectedDocumentID) } },
        overrideAccess: true,
      })
    }
    if (rollbackDocumentID) {
      await payload.delete({
        collection: 'news',
        id: rollbackDocumentID,
        context: withPublicationServiceContext(),
        overrideAccess: true,
      })
      await payload.delete({
        collection: 'publication-registry',
        context: withPublicationServiceContext(),
        where: { documentID: { equals: String(rollbackDocumentID) } },
        overrideAccess: true,
      })
    }
    if (mediaDocumentID) {
      await payload.delete({
        collection: 'news',
        id: mediaDocumentID,
        context: withPublicationServiceContext(),
        overrideAccess: true,
      })
      await payload.delete({
        collection: 'publication-registry',
        context: withPublicationServiceContext(),
        where: { documentID: { equals: String(mediaDocumentID) } },
        overrideAccess: true,
      })
    }
    if (legacyDocumentID) {
      await payload.delete({
        collection: 'news',
        id: legacyDocumentID,
        context: withPublicationServiceContext(),
        overrideAccess: true,
      })
    }
    if (arabicDraftDocumentID) {
      await payload.delete({
        collection: 'news',
        id: arabicDraftDocumentID,
        context: withPublicationServiceContext(),
        overrideAccess: true,
      })
    }
    if (inactiveUserID) {
      await payload.delete({ collection: 'users', id: inactiveUserID, overrideAccess: true })
    }
    for (const id of mediaIDs) {
      await payload.delete({ collection: 'media', id, overrideAccess: true, user: editor })
    }
    if (editor) {
      await payload.delete({ collection: 'users', id: editor.id, overrideAccess: true })
    }
    await rm(mediaDirectory, { recursive: true, force: true })
  })

  it('pins public reads to the published version and publishes locales independently', async () => {
    const englishReq = await createLocalReq({ locale: 'en', user: editor }, payload)
    const created = await payload.create({
      collection: 'news',
      data: {
        title: 'English V1',
        slug: slugEN,
        summary: 'English summary V1',
        category: 'update',
        author: editor.id,
      },
      draft: true,
      locale: 'en',
      user: editor,
      overrideAccess: false,
    })
    documentID = created.id

    await publishContentLocale(englishReq, {
      collection: 'news',
      documentID: String(documentID),
      locale: 'en',
    })

    const englishV1 = await payload.findByID({
      collection: 'news',
      id: documentID,
      locale: 'en',
      overrideAccess: false,
    })
    expect(englishV1.title).toBe('English V1')
    await expect(
      payload.find({
        collection: 'news',
        locale: 'all',
        overrideAccess: false,
        where: { id: { equals: documentID } },
      }),
    ).rejects.toThrow()
    await expect(
      payload.find({
        collection: 'news',
        draft: true,
        locale: 'en',
        overrideAccess: false,
        where: { id: { equals: documentID } },
      }),
    ).rejects.toThrow()

    await payload.update({
      collection: 'news',
      id: documentID,
      data: { title: 'English V2', summary: 'English summary V2' },
      draft: true,
      locale: 'en',
      user: editor,
      overrideAccess: false,
    })

    const stillEnglishV1 = await payload.findByID({
      collection: 'news',
      id: documentID,
      locale: 'en',
      overrideAccess: false,
    })
    expect(stillEnglishV1.title).toBe('English V1')
    expect(stillEnglishV1.summary).toBe('English summary V1')

    await payload.update({
      collection: 'news',
      id: documentID,
      data: {
        title: 'العنوان العربي',
        slug: slugAR,
        summary: 'ملخص عربي',
      },
      draft: true,
      locale: 'ar',
      user: editor,
      overrideAccess: false,
    })

    const arabicReq = await createLocalReq({ locale: 'ar', user: editor }, payload)
    await publishContentLocale(arabicReq, {
      collection: 'news',
      documentID: String(documentID),
      locale: 'ar',
    })

    const arabicPublished = await payload.findByID({
      collection: 'news',
      id: documentID,
      locale: 'ar',
      overrideAccess: false,
    })
    expect(arabicPublished.title).toBe('العنوان العربي')

    const englishUnchanged = await payload.findByID({
      collection: 'news',
      id: documentID,
      locale: 'en',
      overrideAccess: false,
    })
    expect(englishUnchanged.title).toBe('English V1')

    await publishContentLocale(englishReq, {
      collection: 'news',
      documentID: String(documentID),
      locale: 'en',
    })

    const englishV2 = await payload.findByID({
      collection: 'news',
      id: documentID,
      locale: 'en',
      overrideAccess: false,
    })
    expect(englishV2.title).toBe('English V2')

    await unpublishContentLocale(arabicReq, {
      collection: 'news',
      documentID: String(documentID),
      locale: 'ar',
    })
    await expect(
      payload.findByID({
        collection: 'news',
        id: documentID,
        locale: 'ar',
        overrideAccess: false,
      }),
    ).rejects.toThrow()

    const englishAfterArabicUnpublish = await payload.findByID({
      collection: 'news',
      id: documentID,
      locale: 'en',
      overrideAccess: false,
    })
    expect(englishAfterArabicUnpublish.title).toBe('English V2')
  })

  it('rejects direct publication and inactive managers', async () => {
    const created = await payload.create({
      collection: 'news',
      data: {
        title: 'Protected draft',
        slug: `${slugEN}-protected`,
        summary: 'This remains a draft.',
        category: 'update',
        author: editor.id,
      },
      draft: true,
      locale: 'en',
      user: editor,
      overrideAccess: false,
    })
    protectedDocumentID = created.id

    await expect(
      payload.update({
        collection: 'news',
        id: created.id,
        data: { title: 'Unauthorized publication' },
        draft: false,
        locale: 'en',
        user: editor,
        overrideAccess: true,
      }),
    ).rejects.toThrow()

    const registryBeforePublishAttempt = await payload.find({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      overrideAccess: true,
      where: {
        and: [
          { collection: { equals: 'news' } },
          { documentID: { equals: String(created.id) } },
          { locale: { equals: 'en' } },
        ],
      },
    })
    expect(registryBeforePublishAttempt.docs).toHaveLength(1)
    expect(registryBeforePublishAttempt.docs[0]?.publishedVersionID).toBeFalsy()

    await publishContentLocale(await createLocalReq({ locale: 'en', user: editor }, payload), {
      collection: 'news',
      documentID: String(created.id),
      locale: 'en',
    })

    const registryBeforeDirectUpdate = await payload.find({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      overrideAccess: true,
      where: {
        and: [
          { collection: { equals: 'news' } },
          { documentID: { equals: String(created.id) } },
          { locale: { equals: 'en' } },
        ],
      },
    })
    const publishedVersionID = registryBeforeDirectUpdate.docs[0]?.publishedVersionID
    expect(publishedVersionID).toBeTruthy()

    await expect(
      payload.update({
        collection: 'news',
        id: created.id,
        data: { title: 'Unauthorized replacement', _status: 'published' },
        draft: false,
        locale: 'en',
        user: editor,
        overrideAccess: true,
      }),
    ).rejects.toThrow()

    const stillPublished = await payload.findByID({
      collection: 'news',
      id: created.id,
      locale: 'en',
      overrideAccess: false,
    })
    expect(stillPublished.title).toBe('Protected draft')

    const registryAfterDirectUpdate = await payload.find({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      overrideAccess: true,
      where: {
        and: [
          { collection: { equals: 'news' } },
          { documentID: { equals: String(created.id) } },
          { locale: { equals: 'en' } },
        ],
      },
    })
    expect(registryAfterDirectUpdate.docs[0]?.publishedVersionID).toBe(publishedVersionID)

    const inactiveUser = await payload.create({
      collection: 'users',
      data: {
        email: `inactive-${suffix}@example.test`,
        password: 'test-password',
        role: 'editor',
        isActive: false,
      },
      overrideAccess: true,
    })
    inactiveUserID = inactiveUser.id
    const inactiveReq = await createLocalReq({ locale: 'en', user: inactiveUser }, payload)

    await expect(
      publishContentLocale(inactiveReq, {
        collection: 'news',
        documentID: String(created.id),
        locale: 'en',
      }),
    ).rejects.toThrow()
  })

  it('pins Home to its published snapshot and rolls back failed publication', async () => {
    const englishReq = await createLocalReq({ locale: 'en', user: editor }, payload)
    const updateHome = async (locale: 'en' | 'ar', title: string) =>
      payload.updateGlobal({
        slug: 'home',
        data: { hero: { title, summary: `${title} summary` } },
        draft: true,
        locale,
        user: editor,
        overrideAccess: false,
      })

    await updateHome('en', 'Home English V1')
    await publishContentLocale(englishReq, {
      collection: 'home',
      documentID: 'home',
      locale: 'en',
    })
    await updateHome('en', 'Home English V2')
    const registryBeforeDirectUpdate = await payload.find({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      overrideAccess: true,
      where: {
        and: [
          { collection: { equals: 'home' } },
          { documentID: { equals: 'home' } },
          { locale: { equals: 'en' } },
        ],
      },
    })
    const homePublishedVersionID = registryBeforeDirectUpdate.docs[0]?.publishedVersionID
    await expect(
      payload.updateGlobal({
        slug: 'home',
        data: { hero: { title: 'Unauthorized Home publication' } },
        draft: false,
        locale: 'en',
        user: editor,
        overrideAccess: true,
      }),
    ).rejects.toThrow()

    const publicHomeV1 = await payload.findGlobal({
      slug: 'home',
      locale: 'en',
      overrideAccess: false,
    })
    expect(publicHomeV1.hero?.title).toBe('Home English V1')
    const registryAfterDirectUpdate = await payload.find({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      overrideAccess: true,
      where: {
        and: [
          { collection: { equals: 'home' } },
          { documentID: { equals: 'home' } },
          { locale: { equals: 'en' } },
        ],
      },
    })
    expect(registryAfterDirectUpdate.docs[0]?.publishedVersionID).toBe(homePublishedVersionID)

    const arabicReq = await createLocalReq({ locale: 'ar', user: editor }, payload)
    await updateHome('ar', 'الصفحة العربية')
    await publishContentLocale(arabicReq, {
      collection: 'home',
      documentID: 'home',
      locale: 'ar',
    })
    const publicHomeArabic = await payload.findGlobal({
      slug: 'home',
      locale: 'ar',
      overrideAccess: false,
    })
    expect(publicHomeArabic.hero?.title).toBe('الصفحة العربية')

    const englishUnchanged = await payload.findGlobal({
      slug: 'home',
      locale: 'en',
      overrideAccess: false,
    })
    expect(englishUnchanged.hero?.title).toBe('Home English V1')

    await publishContentLocale(englishReq, {
      collection: 'home',
      documentID: 'home',
      locale: 'en',
    })
    const publicHomeV2 = await payload.findGlobal({
      slug: 'home',
      locale: 'en',
      overrideAccess: false,
    })
    expect(publicHomeV2.hero?.title).toBe('Home English V2')

    const missingPublicationRequest = await createLocalReq({ locale: 'en', user: editor }, payload)
    await expect(
      publishContentLocale(missingPublicationRequest, {
        collection: 'news',
        documentID: '2147483000',
        locale: 'en',
      }),
    ).rejects.toThrow()
    const missingRegistry = await payload.find({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      overrideAccess: true,
      where: {
        and: [
          { collection: { equals: 'news' } },
          { documentID: { equals: '2147483000' } },
          { locale: { equals: 'en' } },
        ],
      },
    })
    expect(missingRegistry.docs).toHaveLength(0)
  })

  it('rolls back the published version when registry persistence fails', async () => {
    const created = await payload.create({
      collection: 'news',
      data: {
        title: 'Rollback draft',
        slug: `${slugEN}-rollback`,
        summary: 'This must remain unpublished.',
        category: 'update',
        author: editor.id,
      },
      draft: true,
      locale: 'en',
      user: editor,
      overrideAccess: false,
    })
    rollbackDocumentID = created.id

    const postgres = payload.db as unknown as PostgresAdapter
    await postgres.pool.query(`
      CREATE OR REPLACE FUNCTION c03_fail_registry_write() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'C0.3 transaction rollback test';
      END;
      $$
    `)
    await postgres.pool.query(`
      CREATE TRIGGER c03_fail_registry_write
      BEFORE UPDATE ON publication_registry
      FOR EACH ROW EXECUTE FUNCTION c03_fail_registry_write()
    `)

    try {
      await expect(
        publishContentLocale(await createLocalReq({ locale: 'en', user: editor }, payload), {
          collection: 'news',
          documentID: String(created.id),
          locale: 'en',
        }),
      ).rejects.toThrow()
    } finally {
      await postgres.pool.query('DROP TRIGGER IF EXISTS c03_fail_registry_write ON publication_registry')
      await postgres.pool.query('DROP FUNCTION IF EXISTS c03_fail_registry_write()')
    }

    const latestVersions = await payload.findVersions({
      collection: 'news',
      locale: 'en',
      limit: 1,
      overrideAccess: false,
      sort: '-updatedAt',
      where: { parent: { equals: created.id } },
      user: editor,
    })
    expect(latestVersions.docs[0]?.version?._status).toBe('draft')

    await expect(
      payload.findByID({
        collection: 'news',
        id: created.id,
        locale: 'en',
        overrideAccess: false,
      }),
    ).rejects.toThrow()
  })

  it('only exposes media referenced by the published snapshot', async () => {
    const createMedia = async (label: string) => {
      const data = await sharp({
        create: {
          width: 640,
          height: 480,
          channels: 3,
          background: '#ffffff',
        },
      })
        .png()
        .toBuffer()
      const media = await payload.create({
        collection: 'media',
        data: { alt: label },
        file: {
          data: Buffer.from(data),
          mimetype: 'image/png',
          name: `${label.replaceAll(' ', '-')}-${suffix}.png`,
          size: data.length,
        },
        locale: 'en',
        user: editor,
        overrideAccess: false,
      })
      mediaIDs.push(media.id)
      return media
    }

    const publishedMedia = await createMedia('Published cover')
    const draftOnlyMedia = await createMedia('Draft only cover')
    const created = await payload.create({
      collection: 'news',
      data: {
        title: 'Media version V1',
        slug: `${slugEN}-media`,
        summary: 'The published snapshot references one image.',
        category: 'update',
        author: editor.id,
        cover: publishedMedia.id,
      },
      draft: true,
      locale: 'en',
      user: editor,
      overrideAccess: false,
    })
    mediaDocumentID = created.id
    const req = await createLocalReq({ locale: 'en', user: editor }, payload)
    await publishContentLocale(req, {
      collection: 'news',
      documentID: String(created.id),
      locale: 'en',
    })

    await payload.update({
      collection: 'news',
      id: created.id,
      data: { title: 'Media version V2', cover: draftOnlyMedia.id },
      draft: true,
      locale: 'en',
      user: editor,
      overrideAccess: false,
    })

    const publicMedia = await payload.findByID({
      collection: 'media',
      id: publishedMedia.id,
      overrideAccess: false,
    })
    expect(publicMedia.id).toBe(publishedMedia.id)
    const publicMediaList = await payload.find({
      collection: 'media',
      overrideAccess: false,
      where: { id: { in: [publishedMedia.id, draftOnlyMedia.id] } },
    })
    expect(publicMediaList.docs.map(({ id }) => id)).toContain(publishedMedia.id)
    expect(publicMediaList.docs.map(({ id }) => id)).not.toContain(draftOnlyMedia.id)
    await expect(
      payload.findByID({
        collection: 'media',
        id: draftOnlyMedia.id,
        overrideAccess: false,
      }),
    ).rejects.toThrow()
    const pinnedNews = await payload.findByID({
      collection: 'news',
      id: created.id,
      locale: 'en',
      overrideAccess: false,
    })
    expect(pinnedNews.title).toBe('Media version V1')
    expect(typeof publishedMedia.filename).toBe('string')
    expect(typeof publishedMedia.sizes?.thumbnail?.filename).toBe('string')

    await unpublishContentLocale(req, {
      collection: 'news',
      documentID: String(created.id),
      locale: 'en',
    })
    await expect(
      payload.findByID({
        collection: 'media',
        id: publishedMedia.id,
        overrideAccess: false,
      }),
    ).rejects.toThrow()

    await payload.delete({
      collection: 'news',
      id: created.id,
      context: withPublicationServiceContext(),
      overrideAccess: true,
    })
    mediaDocumentID = 0
    const deletedRegistryRows = await payload.find({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      overrideAccess: true,
      where: { documentID: { equals: String(created.id) } },
    })
    expect(deletedRegistryRows.docs).toHaveLength(0)
  })

  it('serves existing B5 English fields without backfilling the legacy columns', async () => {
    legacyDocumentID = 2_000_000_000 + (suffix % 100_000_000)
    const postgres = payload.db as unknown as PostgresAdapter
    const imageData = await sharp({
      create: {
        width: 640,
        height: 480,
        channels: 3,
        background: '#ffffff',
      },
    })
      .png()
      .toBuffer()
    const legacyMedia = await payload.create({
      collection: 'media',
      data: { alt: 'Legacy English cover' },
      file: {
        data: Buffer.from(imageData),
        mimetype: 'image/png',
        name: `legacy-b5-${suffix}.png`,
        size: imageData.length,
      },
      locale: 'en',
      user: editor,
      overrideAccess: false,
    })
    mediaIDs.push(legacyMedia.id)
    const legacyContent = {
      root: {
        type: 'root',
        children: [],
        direction: null,
        format: '',
        indent: 0,
        version: 1,
      },
    }
    await postgres.pool.query(
      `INSERT INTO "public"."news"
        ("id", "title", "slug", "summary", "content", "category", "cover_id", "author_id", "_status")
       VALUES ($1, $2, $3, $4, $5::jsonb, 'update', $6, $7, 'published')`,
      [
        legacyDocumentID,
        'Legacy B5 English title',
        `${slugEN}-legacy`,
        'Legacy B5 summary',
        JSON.stringify(legacyContent),
        legacyMedia.id,
        editor.id,
      ],
    )

    const legacyBeforeDraft = await postgres.pool.query(
      `SELECT "title", "slug", "summary", "content", "cover_id", "_status"
       FROM "public"."news" WHERE "id" = $1`,
      [legacyDocumentID],
    )
    expect(legacyBeforeDraft.rows).toHaveLength(1)

    await payload.update({
      collection: 'news',
      id: legacyDocumentID,
      data: {
        title: 'مسودة عربية',
        slug: `${slugAR}-legacy`,
        summary: 'مسودة عربية غير منشورة',
      },
      draft: true,
      locale: 'ar',
      user: editor,
      overrideAccess: false,
    })

    const legacyNews = await payload.findByID({
      collection: 'news',
      id: legacyDocumentID,
      locale: 'en',
      overrideAccess: false,
    })
    expect(legacyNews.title).toBe('Legacy B5 English title')
    expect(legacyNews.slug).toBe(`${slugEN}-legacy`)
    expect(legacyNews.summary).toBe('Legacy B5 summary')
    expect(legacyNews.content).toEqual(legacyContent)
    expect(
      typeof legacyNews.cover === 'object' && legacyNews.cover !== null
        ? legacyNews.cover.id
        : legacyNews.cover,
    ).toBe(legacyMedia.id)

    const publicFileReq = await createLocalReq({ locale: 'en' }, payload)
    const legacyOriginalFilename = legacyMedia.filename
    const legacyThumbnailFilename = legacyMedia.sizes?.thumbnail?.filename
    if (
      typeof legacyOriginalFilename !== 'string' ||
      typeof legacyThumbnailFilename !== 'string'
    ) {
      throw new Error('Legacy media fixture must include original and thumbnail files.')
    }
    const canReadMediaFile = (filename: string) =>
      readMedia({ req: publicFileReq, id: undefined, data: { filename } })

    expect(await canReadMediaFile(legacyOriginalFilename)).toBe(true)
    expect(await canReadMediaFile(legacyThumbnailFilename)).toBe(true)

    const arabicDraftOnlyMedia = await payload.create({
      collection: 'media',
      data: { alt: 'Arabic draft-only image' },
      file: {
        data: Buffer.from(imageData),
        mimetype: 'image/png',
        name: `arabic-draft-only-${suffix}.png`,
        size: imageData.length,
      },
      locale: 'en',
      user: editor,
      overrideAccess: false,
    })
    mediaIDs.push(arabicDraftOnlyMedia.id)
    const arabicDraftOriginalFilename = arabicDraftOnlyMedia.filename
    const arabicDraftThumbnailFilename = arabicDraftOnlyMedia.sizes?.thumbnail?.filename
    if (
      typeof arabicDraftOriginalFilename !== 'string' ||
      typeof arabicDraftThumbnailFilename !== 'string'
    ) {
      throw new Error('Arabic draft Media fixture must include original and thumbnail files.')
    }
    const arabicDraftOnlyNews = await payload.create({
      collection: 'news',
      data: {
        title: 'محتوى مسودة فقط',
        slug: `${slugAR}-draft-only-${suffix}`,
        summary: 'لا يجوز أن تنشر المسودة هذه الوسائط.',
        category: 'update',
        author: editor.id,
        cover: arabicDraftOnlyMedia.id,
      },
      draft: true,
      locale: 'ar',
      user: editor,
      overrideAccess: false,
    })
    arabicDraftDocumentID = arabicDraftOnlyNews.id
    await expect(
      payload.findByID({
        collection: 'media',
        id: arabicDraftOnlyMedia.id,
        overrideAccess: false,
      }),
    ).rejects.toThrow()
    expect(await canReadMediaFile(arabicDraftOriginalFilename)).toBe(false)
    expect(await canReadMediaFile(arabicDraftThumbnailFilename)).toBe(false)

    const englishUnpublishedRegistry = await payload.create({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      data: {
        collection: 'news',
        documentID: String(legacyDocumentID),
        locale: 'en',
      },
      overrideAccess: true,
    })
    expect(await canReadMediaFile(legacyOriginalFilename)).toBe(false)
    expect(await canReadMediaFile(legacyThumbnailFilename)).toBe(false)
    await payload.delete({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      id: englishUnpublishedRegistry.id,
      overrideAccess: true,
    })
    expect(await canReadMediaFile(legacyOriginalFilename)).toBe(true)
    expect(await canReadMediaFile(legacyThumbnailFilename)).toBe(true)

    await expect(
      payload.findByID({
        collection: 'news',
        id: legacyDocumentID,
        locale: 'ar',
        overrideAccess: false,
      }),
    ).rejects.toThrow()

    const registry = await payload.find({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      overrideAccess: true,
      where: {
        and: [
          { collection: { equals: 'news' } },
          { documentID: { equals: String(legacyDocumentID) } },
          { locale: { equals: 'ar' } },
        ],
      },
    })
    expect(registry.docs).toHaveLength(1)
    expect(registry.docs[0]?.publishedVersionID).toBeFalsy()
    expect(registry.docs[0]?.draftVersionID).toBeTruthy()

    const legacyAfterDraft = await postgres.pool.query(
      `SELECT "title", "slug", "summary", "content", "cover_id", "_status"
       FROM "public"."news" WHERE "id" = $1`,
      [legacyDocumentID],
    )
    expect(legacyAfterDraft.rows).toEqual(legacyBeforeDraft.rows)
    const englishLocaleRows = await postgres.pool.query(
      `SELECT "id" FROM "public"."news_locales" WHERE "_parent_id" = $1 AND "_locale" = 'en'`,
      [legacyDocumentID],
    )
    expect(englishLocaleRows.rows).toHaveLength(0)
    await postgres.pool.query(
      `UPDATE "public"."news" SET "_status" = 'draft' WHERE "id" = $1`,
      [legacyDocumentID],
    )
    expect(await canReadMediaFile(legacyOriginalFilename)).toBe(false)
    expect(await canReadMediaFile(legacyThumbnailFilename)).toBe(false)

    await postgres.pool.query(
      `DELETE FROM "public"."home_locales" WHERE "_parent_id" = 1`,
    )
    await postgres.pool.query(
      `INSERT INTO "public"."home"
        ("id", "hero_title", "hero_summary", "hero_image_id", "_status", "created_at", "updated_at")
       VALUES (1, $1, $2, $3, 'published', now(), now())
       ON CONFLICT ("id") DO UPDATE SET
        "hero_title" = EXCLUDED."hero_title",
        "hero_summary" = EXCLUDED."hero_summary",
        "hero_image_id" = NULL,
        "_status" = 'published',
        "updated_at" = now()`,
      ['Legacy Home English title', 'Legacy Home English summary', null],
    )
    await payload.delete({
      collection: 'publication-registry',
      context: withPublicationServiceContext(),
      overrideAccess: true,
      where: {
        and: [
          { collection: { equals: 'home' } },
          { documentID: { equals: 'home' } },
        ],
      },
    })

    await payload.updateGlobal({
      slug: 'home',
      data: { hero: { title: 'مسودة الصفحة الرئيسية' } },
      draft: true,
      locale: 'ar',
      user: editor,
      overrideAccess: false,
    })

    const legacyHome = await payload.findGlobal({
      slug: 'home',
      locale: 'en',
      overrideAccess: false,
    })
    expect(legacyHome.hero?.title).toBe('Legacy Home English title')
    expect(legacyHome.hero?.summary).toBe('Legacy Home English summary')
    expect(legacyHome.hero?.image).toBeFalsy()
    await expect(
      payload.findGlobal({
        slug: 'home',
        locale: 'ar',
        overrideAccess: false,
      }),
    ).rejects.toThrow()

    const legacyHomeAfterDraft = await postgres.pool.query(
      `SELECT "hero_title", "hero_summary", "hero_image_id", "_status"
       FROM "public"."home" WHERE "id" = 1`,
    )
    expect(legacyHomeAfterDraft.rows).toEqual([
      {
        hero_title: 'Legacy Home English title',
        hero_summary: 'Legacy Home English summary',
        hero_image_id: null,
        _status: 'published',
      },
    ])

    await payload.delete({
      collection: 'news',
      id: legacyDocumentID,
      context: withPublicationServiceContext(),
      overrideAccess: true,
    })
    legacyDocumentID = 0
  })
})
