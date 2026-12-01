import { sql } from '@payloadcms/db-postgres'
import type { PostgresAdapter } from '@payloadcms/db-postgres'
import type {
  Access,
  CollectionBeforeChangeHook,
  CollectionBeforeDeleteHook,
  CollectionAfterChangeHook,
  CollectionBeforeOperationHook,
  CollectionBeforeReadHook,
  GlobalBeforeChangeHook,
  GlobalBeforeOperationHook,
  GlobalBeforeReadHook,
  GlobalAfterReadHook,
  Payload,
  PayloadRequest,
  RequestContext,
  Where,
} from 'payload'
import { Forbidden } from 'payload'
import { isActiveContentManager } from './roles'

export type PublicationCollection = 'news' | 'projects' | 'hubs' | 'home'
export type ContentCollection = Exclude<PublicationCollection, 'home'>
export type PublicationLocale = 'en' | 'ar'

export type PublicationRegistryRow = {
  id: number
  collection: PublicationCollection
  documentID: string
  locale: string
  publishedVersionID?: string | null
  publishedAt?: string | null
  draftVersionID?: string | null
  draftUpdatedAt?: string | null
}

const SERVICE_CONTEXT_KEY = 'xctPublicationService'
const DRAFT_CONTEXT_KEY = 'xctPublicationDraftSave'
const SNAPSHOT_READ_CONTEXT_KEY = 'xctPublicationSnapshotRead'
const SERVICE_CONTEXT_TOKEN = Symbol('xct-publication-service')
const DRAFT_CONTEXT_TOKEN = Symbol('xct-publication-draft-save')
const SNAPSHOT_READ_CONTEXT_TOKEN = Symbol('xct-publication-snapshot-read')

export const withPublicationServiceContext = (context: RequestContext = {}) => ({
  ...context,
  [SERVICE_CONTEXT_KEY]: SERVICE_CONTEXT_TOKEN,
})

export const isPublicationServiceContext = (context: RequestContext) =>
  context[SERVICE_CONTEXT_KEY] === SERVICE_CONTEXT_TOKEN

const withPublicationSnapshotReadContext = (context: RequestContext = {}) => ({
  ...context,
  [SNAPSHOT_READ_CONTEXT_KEY]: SNAPSHOT_READ_CONTEXT_TOKEN,
})

const isPublicationSnapshotReadContext = (context: RequestContext) =>
  context[SNAPSHOT_READ_CONTEXT_KEY] === SNAPSHOT_READ_CONTEXT_TOKEN

const withSnapshotRead = async <T>(
  req: PayloadRequest,
  operation: (context: RequestContext) => Promise<T>,
) => {
  const originalContext = req.context
  try {
    return await operation(withPublicationSnapshotReadContext(originalContext))
  } finally {
    req.context = originalContext
  }
}

const isPublicationDraftContext = (context: RequestContext) =>
  context[DRAFT_CONTEXT_KEY] === DRAFT_CONTEXT_TOKEN

const getLocale = (req: PayloadRequest): string => req.locale ?? 'en'

const isPublicationLocale = (locale: string): locale is PublicationLocale =>
  locale === 'en' || locale === 'ar'

const isPostgresAdapter = (database: unknown): database is PostgresAdapter =>
  typeof database === 'object' &&
  database !== null &&
  'sessions' in database &&
  typeof database.sessions === 'object' &&
  database.sessions !== null

export const acquirePublicationLock = async (
  req: PayloadRequest,
  collection: PublicationCollection,
  documentID: string,
  locale: PublicationLocale,
) => {
  const transactionID = await req.transactionID
  if (!transactionID || !isPostgresAdapter(req.payload.db)) {
    throw new Error('Publication locking requires an active PostgreSQL transaction.')
  }

  const session = req.payload.db.sessions[transactionID]?.db
  if (!session) throw new Error('Could not access the active PostgreSQL transaction.')

  const lockKey = `${collection}:${documentID}:${locale}`
  await session.execute(sql`SELECT pg_advisory_xact_lock(84172933, hashtext(${lockKey}))`)
}

export const lockPublicationDocument: CollectionBeforeChangeHook = async ({
  collection,
  originalDoc,
  operation,
  req,
}) => {
  if (operation === 'create' || !originalDoc?.id) return
  const slug = collection.slug
  if (slug !== 'news' && slug !== 'projects' && slug !== 'hubs') return

  const locale = getLocale(req)
  if (!isPublicationLocale(locale)) {
    throw new Error(`Unsupported publication locale: ${locale}`)
  }
  await acquirePublicationLock(req, slug, String(originalDoc.id), locale)
}

export const removePublicationOnDelete =
  (collection: ContentCollection): CollectionBeforeDeleteHook =>
  async ({ id, req }) => {
    for (const locale of ['en', 'ar'] as const) {
      await acquirePublicationLock(req, collection, String(id), locale)
    }

    await req.payload.delete({
      collection: 'publication-registry',
      context: withPublicationServiceContext(req.context),
      overrideAccess: true,
      req,
      where: {
        and: [
          { collection: { equals: collection } },
          { documentID: { equals: String(id) } },
        ],
      },
    })
  }

export const lockHomePublication: GlobalBeforeChangeHook = async ({ req }) => {
  const locale = getLocale(req)
  if (!isPublicationLocale(locale)) {
    throw new Error(`Unsupported publication locale: ${locale}`)
  }
  await acquirePublicationLock(req, 'home', 'home', locale)
}

const findRegistryRows = async (
  req: PayloadRequest,
  collection: PublicationCollection,
  documentID?: string,
) => {
  const and: Where[] = [{ collection: { equals: collection } }]
  if (documentID !== undefined) and.push({ documentID: { equals: documentID } })

  const rows: PublicationRegistryRow[] = []
  let page = 1
  let totalPages = 1

  while (page <= totalPages) {
    const result = await req.payload.db.find<PublicationRegistryRow>({
      collection: 'publication-registry',
      limit: 1000,
      page,
      req,
      where: { and },
    })
    rows.push(...result.docs)
    totalPages = result.totalPages
    page += 1
  }

  return rows
}

export const findPublicationRow = async (
  req: PayloadRequest,
  collection: PublicationCollection,
  documentID: string,
  locale: string,
) => (await findRegistryRows(req, collection, documentID)).find((row) => row.locale === locale)

export const findPublicationRows = findRegistryRows

const legacyLocalizedColumns = {
  home: ['hero_title', 'hero_summary', 'hero_image_id', 'seo_title', 'seo_description', 'seo_image_id'],
  hubs: ['title', 'slug', 'summary', 'description'],
  media: ['alt'],
  news: ['title', 'slug', 'summary', 'content'],
  projects: ['title', 'slug', 'summary', 'description'],
} as const

export const findLegacyLocalizedFields = async (
  req: PayloadRequest,
  collection: keyof typeof legacyLocalizedColumns,
  documentID: number | string,
) => {
  if (!isPostgresAdapter(req.payload.db)) {
    throw new Error('Legacy localization reads require the PostgreSQL database adapter.')
  }

  const columns = legacyLocalizedColumns[collection].map((column) => `"${column}"`).join(', ')
  const id = Number(documentID)
  if (!Number.isSafeInteger(id) || id < 1) return undefined

  const result = await req.payload.db.pool.query<Record<string, unknown>>(
    `SELECT ${columns} FROM "public"."${collection}" WHERE "id" = $1`,
    [id],
  )
  const row = result.rows[0]
  if (!row) return undefined

  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null))
}

export const findPublishedPublicationRows = async (
  req: PayloadRequest,
  collection: PublicationCollection,
) =>
  (await findRegistryRows(req, collection)).filter(
    (row) => row.publishedVersionID !== null && row.publishedVersionID !== undefined,
  )

const versionIDsFor = (rows: PublicationRegistryRow[], locale: string) =>
  rows
    .filter((row) => row.locale === locale && row.publishedVersionID !== null && row.publishedVersionID !== undefined)
    .map(({ publishedVersionID }) => publishedVersionID as string)

const numericVersionIDsFor = (rows: PublicationRegistryRow[], locale: string) =>
  [...new Set(versionIDsFor(rows, locale).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]

const numericDocumentIDsFor = (rows: PublicationRegistryRow[], locale: string) =>
  rows
    .filter((row) => row.locale === locale && row.publishedVersionID !== null && row.publishedVersionID !== undefined)
    .map(({ documentID }) => Number(documentID))
    .filter((id) => Number.isSafeInteger(id) && id > 0)

const getCollectionReadWhere = async (
  req: PayloadRequest,
  collection: ContentCollection,
): Promise<Where | false> => {
  const locale = getLocale(req)
  if (!isPublicationLocale(locale)) return false

  const rows = await findRegistryRows(req, collection)
  const publishedIDs = numericDocumentIDsFor(rows, locale)
  const registeredIDs = [...new Set(
    rows
      .filter(({ locale: registeredLocale }) => registeredLocale === locale)
      .map(({ documentID }) => Number(documentID))
      .filter((id) => Number.isSafeInteger(id) && id > 0),
  )]
  const clauses: Where[] = []

  if (publishedIDs.length > 0) clauses.push({ id: { in: [...new Set(publishedIDs)] } })

  if (locale === 'en') {
    clauses.push({
      and: [
        { _status: { equals: 'published' } },
        ...(registeredIDs.length > 0 ? [{ id: { not_in: registeredIDs } }] : []),
      ],
    })
  }

  return clauses.length === 0 ? false : { or: clauses }
}

export const readPublishedContent: Access = async ({ req }) => {
  if (isActiveContentManager(req.user)) return true

  return getCollectionReadWhere(req, 'news')
}

export const readPublishedProjects: Access = async ({ req }) => {
  if (isActiveContentManager(req.user)) return true

  return getCollectionReadWhere(req, 'projects')
}

export const readPublishedHubs: Access = async ({ req }) => {
  if (isActiveContentManager(req.user)) return true

  return getCollectionReadWhere(req, 'hubs')
}

const readPublishedVersionsFor = async (
  req: PayloadRequest,
  collection: ContentCollection,
): Promise<Where | boolean> => {
  if (isActiveContentManager(req.user) || isPublicationServiceContext(req.context)) return true

  const locale = getLocale(req)
  if (!isPublicationLocale(locale)) return false

  const rows = await findRegistryRows(req, collection)
  const ids = numericVersionIDsFor(rows, locale)
  return ids.length > 0 ? { id: { in: ids } } : false
}

export const readPublishedNewsVersions: Access = ({ req }) =>
  readPublishedVersionsFor(req, 'news')

export const readPublishedProjectVersions: Access = ({ req }) =>
  readPublishedVersionsFor(req, 'projects')

export const readPublishedHubVersions: Access = ({ req }) =>
  readPublishedVersionsFor(req, 'hubs')

export const readPublishedHome: Access = async ({ req }) => {
  if (isActiveContentManager(req.user)) return true

  const locale = getLocale(req)
  if (!isPublicationLocale(locale)) return false

  const rows = await findRegistryRows(req, 'home', 'home')
  if (!rows.some((row) => row.locale === locale)) return locale === 'en'
  return rows.some(
    (row) => row.locale === locale && row.publishedVersionID !== null && row.publishedVersionID !== undefined,
  )
}

export const readPublishedHomeVersions: Access = async ({ req }) => {
  if (isActiveContentManager(req.user) || isPublicationServiceContext(req.context)) return true

  const locale = getLocale(req)
  if (!isPublicationLocale(locale)) return false

  const rows = await findRegistryRows(req, 'home', 'home')
  const ids = [...new Set(versionIDsFor(rows, locale))]
  return ids.length > 0 ? { id: { in: ids } } : false
}

export const requirePublicationServiceContext: CollectionBeforeOperationHook = ({
  context,
  req,
}) => {
  if (!isPublicationServiceContext(context)) throw new Forbidden(req.t)
}

export const guardPublicationOperation: CollectionBeforeOperationHook = ({
  args,
  context,
  operation,
  overrideAccess,
  req,
}) => {
  if (isPublicationServiceContext(context)) return args

  const manager = isActiveContentManager(req.user)
  if (operation === 'read' && overrideAccess) return args
  const operationArgs = args as unknown as {
    data?: { _status?: string }
    draft?: boolean
    fallbackLocale?: unknown
    locale?: string
  }
  if (operation === 'read' && !manager) {
    if (
      operationArgs.draft === true ||
      operationArgs.locale === 'all' ||
      req.locale === 'all' ||
      operationArgs.fallbackLocale
    ) {
      throw new Forbidden(req.t)
    }
  }

  if (operation === 'create' || operation === 'update') {
    if (operationArgs.draft === false || operationArgs.data?._status === 'published' || !manager) {
      throw new Forbidden(req.t)
    }
    context[DRAFT_CONTEXT_KEY] = DRAFT_CONTEXT_TOKEN
    if (operationArgs.draft !== true) return { ...args, draft: true }
  }

  return args
}

export const guardPublicationChange: CollectionBeforeChangeHook = ({
  context,
  data,
  req,
}) => {
  if (data._status === 'published' && !isPublicationServiceContext(context)) {
    throw new Forbidden(req.t)
  }

  return data
}
const findVersion = async (
  req: PayloadRequest,
  collection: ContentCollection,
  documentID: string,
  locale: PublicationLocale,
  versionID: string,
) => {
  const numericVersionID = Number(versionID)
  if (!Number.isSafeInteger(numericVersionID) || numericVersionID < 1) return undefined

  const result = await req.payload.db.findVersions({
    collection,
    limit: 1,
    locale,
    pagination: false,
    req,
    where: {
      and: [{ id: { equals: numericVersionID } }, { parent: { equals: Number(documentID) } }],
    },
  })

  return result.docs[0]
}

export const findCollectionVersionByID = findVersion

export const findHomeVersionByID = async (
  req: PayloadRequest,
  locale: PublicationLocale,
  versionID: string,
) =>
  withSnapshotRead(req, async (context) => {
    const versions = await req.payload.findGlobalVersions({
      slug: 'home',
      context,
      limit: 1,
      locale,
      overrideAccess: false,
      pagination: false,
      req,
      where: { id: { equals: versionID } },
    })
    return versions.docs[0]
  })

export const findPublishedCollectionVersion = async (
  req: PayloadRequest,
  collection: ContentCollection,
  documentID: string,
  locale: PublicationLocale,
) => {
  const registry = await findPublicationRow(req, collection, documentID, locale)
  if (!registry?.publishedVersionID) return undefined

  const version = await findVersion(
    req,
    collection,
    documentID,
    locale,
    registry.publishedVersionID,
  )
  if (!version || version.version?._status !== 'published') {
    throw new Error(
      `Publication Registry points to a missing or unpublished ${collection} version.`,
    )
  }

  return version
}

const pinCollectionSnapshot: CollectionBeforeReadHook =
  async ({ collection, doc, overrideAccess, req }) => {
    if (overrideAccess || isActiveContentManager(req.user)) return doc

    const slug = collection.slug
    if (slug !== 'news' && slug !== 'projects' && slug !== 'hubs') return doc

    const locale = getLocale(req)
    if (!isPublicationLocale(locale)) throw new Forbidden(req.t)
    const registry = await findPublicationRow(req, slug, String(doc.id), locale)

    if (!registry) {
      const allRows = await findRegistryRows(req, slug, String(doc.id))
      if (
        !allRows.some((row) => row.locale === locale) &&
        locale === 'en' &&
        doc._status === 'published'
      ) {
        const legacyFields = await findLegacyLocalizedFields(req, slug, doc.id)
        const richTextField = slug === 'news' ? 'content' : 'description'
        if (legacyFields?.[richTextField] !== undefined) {
          legacyFields[richTextField] = { en: legacyFields[richTextField] }
        }
        return legacyFields ? { ...doc, ...legacyFields } : doc
      }
      throw new Forbidden(req.t)
    }

    if (!registry.publishedVersionID) throw new Forbidden(req.t)

    const version = await findVersion(
      req,
      slug,
      String(doc.id),
      locale,
      registry.publishedVersionID,
    )

    if (!version || version.version?._status !== 'published') {
      throw new Error(
        `Publication Registry points to a missing or unpublished ${slug} version.`,
      )
    }

    return {
      ...doc,
      ...version.version,
      id: doc.id,
      _status: 'published',
    }
  }

export const pinPublishedCollectionSnapshot: CollectionBeforeReadHook = (args) =>
  pinCollectionSnapshot(args)

export const syncDraftPublication: CollectionAfterChangeHook = async ({
  collection,
  context,
  doc,
  req,
}) => {
  if (!isPublicationDraftContext(context)) return doc

  const slug = collection.slug
  if (slug !== 'news' && slug !== 'projects' && slug !== 'hubs') return doc

  const locale = getLocale(req)
  if (!isPublicationLocale(locale)) {
    throw new Error(`Unsupported publication locale: ${locale}`)
  }
  const versions = await req.payload.findVersions({
    collection: slug,
    limit: 1,
    locale,
    overrideAccess: false,
    pagination: false,
    req,
    sort: '-updatedAt',
    where: {
      and: [{ parent: { equals: doc.id } }, { latest: { equals: true } }],
    },
  })
  const latest = versions.docs[0]
  if (!latest || latest.version?._status !== 'draft') {
    throw new Error('Unable to identify the saved Payload draft version.')
  }

  await saveDraftPointer(req.payload, req, slug, String(doc.id), locale, String(latest.id))
  return doc
}

const saveDraftPointer = async (
  payload: Payload,
  req: PayloadRequest,
  collection: PublicationCollection,
  documentID: string,
  locale: PublicationLocale,
  draftVersionID: string,
) => {
  const existing = await findPublicationRow(req, collection, documentID, locale)
  const context = withPublicationServiceContext(req.context)
  const data = {
    collection,
    documentID,
    locale,
    draftVersionID,
    draftUpdatedAt: new Date().toISOString(),
    ...(existing?.publishedVersionID
      ? {
          publishedVersionID: existing.publishedVersionID,
          publishedAt: existing.publishedAt,
        }
      : {}),
  }

  if (existing) {
    await payload.update({
      collection: 'publication-registry',
      context,
      data,
      id: existing.id,
      overrideAccess: false,
      req,
    })
  } else {
    await payload.create({
      collection: 'publication-registry',
      context,
      data,
      overrideAccess: false,
      req,
    })
  }
}

export const syncGlobalDraftPublication: import('payload').GlobalAfterChangeHook = async ({
  context,
  doc,
  global,
  req,
}) => {
  if (!isPublicationDraftContext(context) || global.slug !== 'home') return doc

  const locale = getLocale(req)
  if (!isPublicationLocale(locale)) {
    throw new Error(`Unsupported publication locale: ${locale}`)
  }
  const versions = await req.payload.db.findGlobalVersions({
    global: 'home',
    limit: 1,
    locale,
    pagination: false,
    req,
    sort: '-updatedAt',
    where: { latest: { equals: true } },
  })
  const latest = versions.docs[0]
  if (!latest || latest.version?._status !== 'draft') {
    throw new Error('Unable to identify the saved Home draft version.')
  }

  const existing = await findPublicationRow(req, 'home', 'home', locale)
  const data = {
    collection: 'home' as const,
    documentID: 'home',
    locale,
    draftVersionID: String(latest.id),
    draftUpdatedAt: new Date().toISOString(),
    ...(existing?.publishedVersionID
      ? {
          publishedVersionID: existing.publishedVersionID,
          publishedAt: existing.publishedAt,
        }
      : {}),
  }
  const contextWithService = withPublicationServiceContext(req.context)

  if (existing) {
    await req.payload.update({
      collection: 'publication-registry',
      context: contextWithService,
      data,
      id: existing.id,
      overrideAccess: false,
      req,
    })
  } else {
    await req.payload.create({
      collection: 'publication-registry',
      context: contextWithService,
      data,
      overrideAccess: false,
      req,
    })
  }

  return doc
}

export const pinPublishedHomeSnapshot: GlobalAfterReadHook = async ({
  doc,
  global,
  overrideAccess,
  req,
}) => {
  if (
    overrideAccess ||
    isActiveContentManager(req.user) ||
    global.slug !== 'home' ||
    isPublicationSnapshotReadContext(req.context)
  ) return doc

  const locale = getLocale(req)
  if (!isPublicationLocale(locale)) throw new Forbidden(req.t)
  const registry = await findPublicationRow(req, 'home', 'home', locale)
  if (!registry) {
    const allRows = await findRegistryRows(req, 'home', 'home')
    if (
      !allRows.some((row) => row.locale === locale) &&
      locale === 'en' &&
      doc._status === 'published'
    ) return doc
    throw new Forbidden(req.t)
  }
  if (!registry.publishedVersionID) throw new Forbidden(req.t)

  const version = await findHomeVersionByID(req, locale, registry.publishedVersionID)
  if (!version || version.version?._status !== 'published') {
    throw new Error('Publication Registry points to a missing or unpublished Home version.')
  }

  return { ...doc, ...version.version, _status: 'published' }
}

export const restoreLegacyHomeLocalization: GlobalBeforeReadHook = async ({
  doc,
  global,
  req,
}) => {
  if (global.slug !== 'home' || getLocale(req) !== 'en' || doc._status !== 'published') return doc

  const registryRows = await findRegistryRows(req, 'home', 'home')
  if (registryRows.some((row) => row.locale === 'en')) return doc

  const legacy = await findLegacyLocalizedFields(req, 'home', doc.id)
  if (!legacy) return doc

  const hero = doc.hero as Record<string, unknown> | undefined
  const seo = doc.seo as Record<string, unknown> | undefined
  const englishHero = hero?.en as Record<string, unknown> | undefined
  const englishSEO = seo?.en as Record<string, unknown> | undefined

  return {
    ...doc,
    hero: {
      ...hero,
      en: {
        ...englishHero,
        title: legacy.hero_title ?? englishHero?.title,
        summary: legacy.hero_summary ?? englishHero?.summary,
        image: legacy.hero_image_id ?? englishHero?.image,
      },
    },
    seo: {
      ...seo,
      en: {
        ...englishSEO,
        title: legacy.seo_title ?? englishSEO?.title,
        description: legacy.seo_description ?? englishSEO?.description,
        image: legacy.seo_image_id ?? englishSEO?.image,
      },
    },
  }
}

export const restoreLegacyMediaLocalization: CollectionBeforeReadHook = async ({
  collection,
  doc,
  req,
}) => {
  if (collection.slug !== 'media' || getLocale(req) !== 'en' || typeof doc.alt === 'string') {
    return doc
  }

  const legacy = await findLegacyLocalizedFields(req, 'media', doc.id)
  return legacy ? { ...doc, alt: legacy.alt } : doc
}

export const contentCollections: readonly ContentCollection[] = ['news', 'projects', 'hubs']

export const hasPublishedVersion = (row: PublicationRegistryRow | undefined) =>
  row?.publishedVersionID !== null && row?.publishedVersionID !== undefined

export const guardGlobalPublicationOperation: GlobalBeforeOperationHook = ({
  args,
  context,
  operation,
  overrideAccess,
  req,
}) => {
  if (isPublicationServiceContext(context)) return args

  const manager = isActiveContentManager(req.user)
  if (operation === 'read' && overrideAccess) return args
  const operationArgs = args as {
    data?: { _status?: string }
    draft?: boolean
    fallbackLocale?: unknown
    locale?: string
  }

  if (operation === 'read' && !manager) {
    if (
      operationArgs.draft === true ||
      operationArgs.locale === 'all' ||
      req.locale === 'all' ||
      operationArgs.fallbackLocale
    ) {
      throw new Forbidden(req.t)
    }
  }

  if (operation === 'update') {
    if (operationArgs.draft === false || operationArgs.data?._status === 'published' || !manager) {
      throw new Forbidden(req.t)
    }
    context[DRAFT_CONTEXT_KEY] = DRAFT_CONTEXT_TOKEN
    if (operationArgs.draft !== true) return { ...args, draft: true }
  }

  return args
}

export const guardGlobalPublicationChange: GlobalBeforeChangeHook = ({
  context,
  data,
  req,
}) => {
  if (data._status === 'published' && !isPublicationServiceContext(context)) {
    throw new Forbidden(req.t)
  }

  return data
}
