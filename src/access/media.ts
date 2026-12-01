import { sql } from '@payloadcms/db-postgres'
import type { PostgresAdapter } from '@payloadcms/db-postgres'
import {
  Forbidden,
  type Access,
  type CollectionBeforeChangeHook,
  type CollectionBeforeDeleteHook,
  type GlobalBeforeChangeHook,
  type PayloadRequest,
} from 'payload'
import {
  findCollectionVersionByID,
  findHomeVersionByID,
  findPublicationRows,
  findPublishedPublicationRows,
} from './publication'

type MediaID = number | string
type MediaReferenceCollection = 'news' | 'projects' | 'hubs'

const MEDIA_REFERENCE_LOCK_NAMESPACE = 84172932

const relationIDs = (value: unknown): MediaID[] => {
  if (Array.isArray(value)) {
    return value.flatMap(relationIDs)
  }

  if (typeof value === 'number' || typeof value === 'string') {
    return [value]
  }

  if (typeof value === 'object' && value !== null && 'id' in value) {
    return relationIDs(value.id)
  }

  return []
}

const hasMediaID = (values: unknown[], id: MediaID) =>
  values.flatMap(relationIDs).some((referenceID) => String(referenceID) === String(id))

const isPostgresAdapter = (database: unknown): database is PostgresAdapter =>
  typeof database === 'object' &&
  database !== null &&
  'sessions' in database &&
  typeof database.sessions === 'object' &&
  database.sessions !== null

const normalizedMediaIDs = (values: unknown[]) =>
  [...new Set(values.flatMap(relationIDs))].map((id) => {
    const numericID = typeof id === 'number' ? id : /^\d+$/.test(id) ? Number(id) : Number.NaN
    if (!Number.isSafeInteger(numericID) || numericID < 1 || numericID > 2_147_483_647) {
      throw new Error(`Invalid PostgreSQL Media ID: ${id}`)
    }
    return numericID
  })

export const lockMediaIDs = async (req: PayloadRequest, values: unknown[]) => {
  const ids = normalizedMediaIDs(values).sort((a, b) => a - b)
  if (ids.length === 0) return

  const transactionID = await req.transactionID
  if (!isPostgresAdapter(req.payload.db)) {
    throw new Error('Media reference protection requires the PostgreSQL database adapter.')
  }

  const transaction = transactionID ? req.payload.db.sessions[transactionID]?.db : undefined
  if (!transaction) {
    throw new Error('Media reference protection requires an active PostgreSQL transaction.')
  }

  for (const id of ids) {
    await transaction.execute(
      sql`SELECT pg_advisory_xact_lock(${MEDIA_REFERENCE_LOCK_NAMESPACE}, ${id})`,
    )
  }
}

const getPath = (value: unknown, path: string) =>
  path.split('.').reduce<unknown>((current, key) => {
    if (typeof current !== 'object' || current === null || !(key in current)) return undefined
    return (current as Record<string, unknown>)[key]
  }, value)

const hasPath = (value: unknown, path: string) => {
  let current = value
  for (const key of path.split('.')) {
    if (typeof current !== 'object' || current === null || !(key in current)) return false
    current = (current as Record<string, unknown>)[key]
  }
  return true
}

const mediaReferenceChangeHook =
  (paths: string[]): CollectionBeforeChangeHook =>
  async ({ data, operation, originalDoc, req }) => {
    const values: unknown[] = []
    for (const path of paths) {
      if (operation === 'create' || hasPath(data, path)) {
        values.push(getPath(originalDoc, path), getPath(data, path))
      }
    }
    await lockMediaIDs(req, values)
    return data
  }

const mediaReferenceDeleteHook =
  (collection: MediaReferenceCollection, paths: string[]): CollectionBeforeDeleteHook =>
  async ({ id, req }) => {
    const values: unknown[] = []
    for (const draft of [false, true]) {
      const doc = await req.payload.findByID({
        collection,
        depth: 0,
        disableErrors: true,
        draft,
        id,
        overrideAccess: true,
        req,
      })
      if (doc) {
        values.push(...paths.map((path) => getPath(doc, path)))
      }
    }
    await lockMediaIDs(req, values)
  }

export const lockNewsMediaReferences = mediaReferenceChangeHook(['cover'])
export const lockProjectMediaReferences = mediaReferenceChangeHook(['cover', 'gallery'])
export const lockHubMediaReferences = mediaReferenceChangeHook(['image'])

export const lockNewsMediaReferencesBeforeDelete = mediaReferenceDeleteHook('news', ['cover'])
export const lockProjectMediaReferencesBeforeDelete = mediaReferenceDeleteHook('projects', [
  'cover',
  'gallery',
])
export const lockHubMediaReferencesBeforeDelete = mediaReferenceDeleteHook('hubs', ['image'])

export const lockHomeMediaReferences: GlobalBeforeChangeHook = async ({
  data,
  originalDoc,
  req,
}) => {
  await lockMediaIDs(req, [
    getPath(originalDoc, 'hero.image'),
    getPath(data, 'hero.image'),
    getPath(originalDoc, 'seo.image'),
    getPath(data, 'seo.image'),
  ])
  return data
}

const collectMediaIDs = async (req: PayloadRequest) => {
  const ids = new Set<MediaID>()
  const [newsRegistry, projectRegistry, hubRegistry, homeRegistry] = await Promise.all([
    findPublicationRows(req, 'news'),
    findPublicationRows(req, 'projects'),
    findPublicationRows(req, 'hubs'),
    findPublicationRows(req, 'home', 'home'),
  ])
  const registeredEnglishIDs = {
    news: new Set(
      newsRegistry.filter(({ locale }) => locale === 'en').map(({ documentID }) => documentID),
    ),
    projects: new Set(
      projectRegistry.filter(({ locale }) => locale === 'en').map(({ documentID }) => documentID),
    ),
    hubs: new Set(
      hubRegistry.filter(({ locale }) => locale === 'en').map(({ documentID }) => documentID),
    ),
  }

  let page = 1
  let hasNextPage = true

  while (hasNextPage) {
    const news = await req.payload.find({
      collection: 'news',
      depth: 0,
      limit: 1000,
      overrideAccess: true,
      page,
      req,
      select: { cover: true },
      where: { _status: { equals: 'published' } },
    })
    const projects = await req.payload.find({
      collection: 'projects',
      depth: 0,
      limit: 1000,
      overrideAccess: true,
      page,
      req,
      select: { cover: true, gallery: true },
      where: { _status: { equals: 'published' } },
    })
    const hubs = await req.payload.find({
      collection: 'hubs',
      depth: 0,
      limit: 1000,
      overrideAccess: true,
      page,
      req,
      select: { image: true },
      where: { _status: { equals: 'published' } },
    })
    const home =
      page === 1
        ? await req.payload.findGlobal({
            slug: 'home',
            depth: 0,
            overrideAccess: true,
            req,
          })
        : null

    for (const doc of news.docs) {
      if (!registeredEnglishIDs.news.has(String(doc.id))) {
        relationIDs(doc.cover).forEach((id) => ids.add(id))
      }
    }
    for (const doc of projects.docs) {
      if (!registeredEnglishIDs.projects.has(String(doc.id))) {
        relationIDs(doc.cover).forEach((id) => ids.add(id))
        relationIDs(doc.gallery).forEach((id) => ids.add(id))
      }
    }
    for (const doc of hubs.docs) {
      if (!registeredEnglishIDs.hubs.has(String(doc.id))) {
        relationIDs(doc.image).forEach((id) => ids.add(id))
      }
    }

    const hasEnglishHomeRegistry = homeRegistry.some(({ locale }) => locale === 'en')
    if (!hasEnglishHomeRegistry && home?._status === 'published') {
      const homeData = home as unknown as {
        hero?: { image?: unknown }
        seo?: { image?: unknown }
      }
      relationIDs(homeData.hero?.image).forEach((id) => ids.add(id))
      relationIDs(homeData.seo?.image).forEach((id) => ids.add(id))
    }

    hasNextPage = news.hasNextPage || projects.hasNextPage || hubs.hasNextPage
    page += 1
  }

  for (const collection of ['news', 'projects', 'hubs'] as const) {
    const rows = await findPublishedPublicationRows(req, collection)
    for (const row of rows) {
      if (!row.publishedVersionID) continue
      const version = await findCollectionVersionByID(
        req,
        collection,
        row.documentID,
        row.locale as 'en' | 'ar',
        row.publishedVersionID,
      )
      if (!version || version.version?._status !== 'published') continue
      const data = version.version as unknown as Record<string, unknown>
      const fields =
        collection === 'news'
          ? ['cover']
          : collection === 'projects'
            ? ['cover', 'gallery']
            : ['image']
      for (const field of fields) {
        relationIDs(data[field]).forEach((id) => ids.add(id))
      }
    }
  }

  for (const row of await findPublishedPublicationRows(req, 'home')) {
    if (!row.publishedVersionID) continue
    const version = await findHomeVersionByID(
      req,
      row.locale as 'en' | 'ar',
      row.publishedVersionID,
    )
    const versionData = version?.version as
      | { hero?: { image?: unknown }; seo?: { image?: unknown } }
      | undefined
    relationIDs(versionData?.hero?.image).forEach((id) => ids.add(id))
    relationIDs(versionData?.seo?.image).forEach((id) => ids.add(id))
  }

  return [...ids]
}

const hasHomeReference = async (
  req: PayloadRequest,
  id: MediaID,
  draft: boolean,
  publishedOnly = false,
) => {
  if (draft) {
    const versions = await req.payload.findGlobalVersions({
      slug: 'home',
      limit: 1,
      overrideAccess: true,
      pagination: false,
      req,
      sort: '-updatedAt',
    })
    const latestVersion = versions.docs[0]?.version
    if (latestVersion?._status !== 'draft') {
      return false
    }

    const versionData = latestVersion as unknown as {
      hero?: { image?: unknown }
      seo?: { image?: unknown }
    }
    return hasMediaID([versionData.hero?.image, versionData.seo?.image], id)
  }

  const home = await req.payload.findGlobal({
    slug: 'home',
    depth: 0,
    draft: false,
    overrideAccess: true,
    req,
  })
  if (publishedOnly && home._status !== 'published') {
    return false
  }

  const homeData = home as unknown as {
    hero?: { image?: unknown }
    seo?: { image?: unknown }
  }

  return hasMediaID([homeData.hero?.image, homeData.seo?.image], id)
}

const hasLegacyPublishedCollectionReference = async (
  req: PayloadRequest,
  collection: 'news' | 'projects' | 'hubs',
  field: 'cover' | 'gallery' | 'image',
  id: MediaID,
) => {
  const [results, registryRows] = await Promise.all([
    req.payload.find({
      collection,
      depth: 0,
      draft: false,
      limit: 1000,
      overrideAccess: true,
      req,
      where: {
        and: [{ _status: { equals: 'published' } }, { [field]: { equals: id } }],
      },
    }),
    findPublicationRows(req, collection),
  ])
  const registeredEnglishIDs = new Set(
    registryRows
      .filter(({ locale }) => locale === 'en')
      .map(({ documentID }) => documentID),
  )
  return results.docs.some((doc) => !registeredEnglishIDs.has(String(doc.id)))
}

const hasRegisteredMediaReference = async (
  req: PayloadRequest,
  id: MediaID,
  includeDrafts = false,
) => {
  const collections = [
    { collection: 'news' as const, fields: ['cover'] as const },
    { collection: 'projects' as const, fields: ['cover', 'gallery'] as const },
    { collection: 'hubs' as const, fields: ['image'] as const },
  ]

  for (const { collection, fields } of collections) {
    const rows = includeDrafts
      ? await findPublicationRows(req, collection)
      : await findPublishedPublicationRows(req, collection)
    for (const row of rows) {
      const versionIDs = [
        row.publishedVersionID,
        ...(includeDrafts ? [row.draftVersionID] : []),
      ].filter((versionID): versionID is string => Boolean(versionID))
      for (const versionID of versionIDs) {
        const version = await findCollectionVersionByID(
          req,
          collection,
          row.documentID,
          row.locale as 'en' | 'ar',
          versionID,
        )
        if (!version || (!includeDrafts && version.version?._status !== 'published')) continue
        const data = version.version as unknown as Record<string, unknown>
        if (fields.some((field) => hasMediaID([data[field]], id))) return true
      }
    }
  }

  const allHomeRows = await findPublicationRows(req, 'home', 'home')
  const homeRows = includeDrafts
    ? allHomeRows
    : allHomeRows.filter(
        ({ publishedVersionID }) =>
          publishedVersionID !== null && publishedVersionID !== undefined,
      )
  for (const row of homeRows) {
    const versionIDs = [
      row.publishedVersionID,
      ...(includeDrafts ? [row.draftVersionID] : []),
    ].filter((versionID): versionID is string => Boolean(versionID))
    for (const versionID of versionIDs) {
      const version = await findHomeVersionByID(
        req,
        row.locale as 'en' | 'ar',
        versionID,
      )
      if (!version || (!includeDrafts && version.version?._status !== 'published')) continue
      const versionData = version.version as
        | { hero?: { image?: unknown }; seo?: { image?: unknown } }
        | undefined
      if (hasMediaID([versionData?.hero?.image, versionData?.seo?.image], id)) return true
    }
  }

  return (
    !allHomeRows.some(({ locale }) => locale === 'en') &&
    hasHomeReference(req, id, false, true)
  )
}

const isPublishedMediaReference = async (req: PayloadRequest, id: MediaID) => {
  if (await hasRegisteredMediaReference(req, id)) return true
  if (await hasLegacyPublishedCollectionReference(req, 'news', 'cover', id)) return true
  if (await hasLegacyPublishedCollectionReference(req, 'projects', 'cover', id)) return true
  if (await hasLegacyPublishedCollectionReference(req, 'projects', 'gallery', id)) return true
  return hasLegacyPublishedCollectionReference(req, 'hubs', 'image', id)
}

export const readMedia: Access = async ({ data, id, req }) => {
  if (req.user?.isActive !== false && (req.user?.role === 'admin' || req.user?.role === 'editor')) {
    return true
  }

  if (id !== undefined) {
    return isPublishedMediaReference(req, id)
  }

  const filename =
    typeof data === 'object' && data !== null && 'filename' in data ? data.filename : undefined
  if (typeof filename === 'string') {
    const imageSizes = req.payload.collections.media.config.upload?.imageSizes ?? []
    const media = await req.payload.db.findOne({
      collection: 'media',
      req,
      where: {
        or: [
          { filename: { equals: filename } },
          ...imageSizes.map(({ name }) => ({
            [`sizes.${name}.filename`]: { equals: filename },
          })),
        ],
      },
    })
    return media ? isPublishedMediaReference(req, media.id) : false
  }

  const ids = new Set<MediaID>(await collectMediaIDs(req))
  return ids.size > 0 ? { id: { in: [...ids] } } : false
}

const hasAnyCollectionReference = async (
  req: PayloadRequest,
  collection: 'news' | 'projects' | 'hubs',
  field: 'cover' | 'gallery' | 'image',
  id: MediaID,
  draft: boolean,
) => {
  const options = {
    depth: 0 as const,
    draft,
    limit: 1,
    overrideAccess: true,
    req,
    where: { [field]: { equals: id } },
  }

  if (collection === 'news') {
    return (await req.payload.find({ ...options, collection })).docs.length > 0
  }
  if (collection === 'projects') {
    return (await req.payload.find({ ...options, collection })).docs.length > 0
  }
  return (await req.payload.find({ ...options, collection })).docs.length > 0
}

export const preventDeletingReferencedMedia: CollectionBeforeDeleteHook = async ({ id, req }) => {
  await lockMediaIDs(req, [id])

  if (await hasRegisteredMediaReference(req, id, true)) {
    throw new Forbidden(req.t)
  }

  for (const draft of [false, true]) {
    if (
      (await hasAnyCollectionReference(req, 'news', 'cover', id, draft)) ||
      (await hasAnyCollectionReference(req, 'projects', 'cover', id, draft)) ||
      (await hasAnyCollectionReference(req, 'projects', 'gallery', id, draft)) ||
      (await hasAnyCollectionReference(req, 'hubs', 'image', id, draft)) ||
      (await hasHomeReference(req, id, draft))
    ) {
      throw new Forbidden(req.t)
    }
  }
}
