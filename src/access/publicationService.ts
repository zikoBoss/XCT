import type { PostgresAdapter } from '@payloadcms/db-postgres'
import { APIError, Forbidden, type Payload, type PayloadRequest, type Where } from 'payload'
import { lockMediaIDs } from './media'
import {
  findPublicationRow,
  findCollectionVersionByID,
  acquirePublicationLock,
  type ContentCollection,
  type PublicationCollection,
  type PublicationLocale,
  type PublicationRegistryRow,
  withPublicationServiceContext,
} from './publication'
import { isActiveContentManager } from './roles'

export type PublicationTarget = {
  collection: PublicationCollection
  documentID: string
  locale: PublicationLocale
}

const isPostgresAdapter = (database: unknown): database is PostgresAdapter =>
  typeof database === 'object' &&
  database !== null &&
  'sessions' in database &&
  typeof database.sessions === 'object' &&
  database.sessions !== null

const getCollectionDraft = async (
  req: PayloadRequest,
  collection: ContentCollection,
  documentID: string,
  locale: PublicationLocale,
  draftVersionID?: string | null,
) => {
  if (!draftVersionID) return undefined

  const numericID = Number(draftVersionID)
  if (!Number.isSafeInteger(numericID) || numericID < 1) return undefined

  const result = await req.payload.findVersions({
    collection,
    depth: 0,
    limit: 1,
    locale,
    overrideAccess: false,
    pagination: false,
    req,
    where: {
      and: [{ id: { equals: numericID } }, { parent: { equals: Number(documentID) } }],
    },
  })

  const version = result.docs[0]
  return version?.version?._status === 'draft' ? version : undefined
}

const getHomeDraft = async (
  req: PayloadRequest,
  locale: PublicationLocale,
  draftVersionID?: string | null,
) => {
  if (!draftVersionID) return undefined

  const where: Where = { id: { equals: draftVersionID } }
  const versions = await req.payload.findGlobalVersions({
    slug: 'home',
    depth: 0,
    limit: 1,
    locale,
    overrideAccess: false,
    pagination: false,
    req,
    context: withPublicationServiceContext(req.context),
    where,
  })
  const version = versions.docs[0]
  return version?.version?._status === 'draft' ? version : undefined
}

const getEditableData = (
  value: Record<string, unknown>,
  collection: PublicationCollection,
  editor: boolean,
) => {
  const excluded = new Set([
    'id',
    'collection',
    'createdAt',
    'updatedAt',
    '_status',
    'author',
    'latest',
    'parent',
  ])
  if (collection === 'home' && editor) {
    excluded.add('seo')
    excluded.add('displaySettings')
  }

  return Object.fromEntries(
    Object.entries(value).filter(([key, fieldValue]) => !excluded.has(key) && fieldValue !== undefined),
  )
}

const updatePublishedDocument = async (
  payload: Payload,
  req: PayloadRequest,
  target: PublicationTarget,
  draftVersion: Record<string, unknown>,
) => {
  const data = {
    ...getEditableData(draftVersion, target.collection, req.user?.role === 'editor'),
    _status: 'published' as const,
  }
  const context = withPublicationServiceContext(req.context)

  if (target.collection === 'home') {
    await payload.updateGlobal({
      slug: 'home',
      context,
      data,
      draft: false,
      locale: target.locale,
      overrideAccess: false,
      req,
    })
    return
  }

  await payload.update({
    collection: target.collection,
    context,
    data,
    draft: false,
    id: Number(target.documentID),
    locale: target.locale,
    overrideAccess: false,
    req,
  })
}

const findNewPublishedVersionID = async (
  req: PayloadRequest,
  target: PublicationTarget,
): Promise<string> => {
  if (target.collection === 'home') {
    const versions = await req.payload.findGlobalVersions({
      slug: 'home',
      depth: 0,
      limit: 1,
      locale: target.locale,
      overrideAccess: false,
      pagination: false,
      req,
      context: withPublicationServiceContext(req.context),
      sort: '-updatedAt',
      where: { latest: { equals: true } },
    })
    const version = versions.docs[0]
    if (!version || version.version?._status !== 'published') {
      throw new Error('Publishing Home did not create a published version.')
    }
    return String(version.id)
  }

  const versions = await req.payload.findVersions({
    collection: target.collection,
    depth: 0,
    limit: 1,
    locale: target.locale,
    overrideAccess: false,
    pagination: false,
    req,
    context: withPublicationServiceContext(req.context),
    sort: '-updatedAt',
    where: {
      and: [
        { parent: { equals: Number(target.documentID) } },
        { latest: { equals: true } },
      ],
    },
  })
  const version = versions.docs[0]
  if (!version || version.version?._status !== 'published') {
    throw new Error('Publishing the document did not create a published version.')
  }
  return String(version.id)
}

const writeRegistry = async (
  payload: Payload,
  req: PayloadRequest,
  target: PublicationTarget,
  current: PublicationRegistryRow | undefined,
  publishedVersionID: string | null,
  publishedAt: string | null,
) => {
  const data = {
    collection: target.collection,
    documentID: target.documentID,
    locale: target.locale,
    publishedVersionID,
    publishedAt,
    draftVersionID: null,
    draftUpdatedAt: null,
  }
  const context = withPublicationServiceContext(req.context)

  if (current) {
    await payload.update({
      collection: 'publication-registry',
      context,
      data,
      id: current.id,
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

const withPublicationTransaction = async <T>(
  req: PayloadRequest,
  operation: () => Promise<T>,
): Promise<T> => {
  const payload = req.payload
  if (!isPostgresAdapter(payload.db)) {
    throw new Error('Publication operations require the PostgreSQL database adapter.')
  }

  const existingTransactionID = await req.transactionID
  const transactionID = existingTransactionID ?? (await payload.db.beginTransaction())
  if (!transactionID) throw new Error('Publication operations require a PostgreSQL transaction.')

  const ownsTransaction = !existingTransactionID
  req.transactionID = transactionID

  try {
    const dbSession = payload.db.sessions[transactionID]?.db
    if (!dbSession) throw new Error('Could not access the active PostgreSQL transaction.')

    const result = await operation()
    if (ownsTransaction) await payload.db.commitTransaction(transactionID)
    return result
  } catch (error) {
    if (ownsTransaction) {
      try {
        await payload.db.rollbackTransaction(transactionID)
      } catch {
        throw new Error('Publication failed and its transaction could not be rolled back.')
      }
    }
    throw error
  } finally {
    if (ownsTransaction) req.transactionID = undefined
  }
}

const getDraftForTarget = async (req: PayloadRequest, target: PublicationTarget) => {
  const registry = await findPublicationRow(
    req,
    target.collection,
    target.documentID,
    target.locale,
  )
  if (target.collection === 'home') {
    return getHomeDraft(req, target.locale, registry?.draftVersionID)
  }
  return getCollectionDraft(
    req,
    target.collection,
    target.documentID,
    target.locale,
    registry?.draftVersionID,
  )
}

const lockPublishedSnapshotMedia = async (
  req: PayloadRequest,
  target: PublicationTarget,
  registry: PublicationRegistryRow | undefined,
) => {
  const versionID = registry?.publishedVersionID
  if (!versionID) return

  if (target.collection === 'home') {
    const versions = await req.payload.findGlobalVersions({
      slug: 'home',
      depth: 0,
      limit: 1,
      locale: target.locale,
      overrideAccess: false,
      pagination: false,
      req,
      context: withPublicationServiceContext(req.context),
      where: { id: { equals: versionID } },
    })
    const version = versions.docs[0]?.version as
      | { hero?: { image?: unknown }; seo?: { image?: unknown } }
      | undefined
    await lockMediaIDs(req, [version?.hero?.image, version?.seo?.image])
    return
  }

  const version = await findCollectionVersionByID(
    req,
    target.collection,
    target.documentID,
    target.locale,
    versionID,
  )
  const data = version?.version as
    | { cover?: unknown; gallery?: unknown; image?: unknown }
    | undefined
  await lockMediaIDs(req, [data?.cover, data?.gallery, data?.image])
}

export const publishContentLocale = async (req: PayloadRequest, target: PublicationTarget) => {
  if (!isActiveContentManager(req.user)) throw new Forbidden(req.t)

  return withPublicationTransaction(req, async () => {
    await acquirePublicationLock(req, target.collection, target.documentID, target.locale)
    const registry = await findPublicationRow(
      req,
      target.collection,
      target.documentID,
      target.locale,
    )
    await lockPublishedSnapshotMedia(req, target, registry)
    const draft = await getDraftForTarget(req, target)
    if (!draft || draft.version?._status !== 'draft') {
      throw new APIError('No saved draft exists for the selected locale.', 409)
    }

    await updatePublishedDocument(
      req.payload,
      req,
      target,
      draft.version as unknown as Record<string, unknown>,
    )
    const publishedVersionID = await findNewPublishedVersionID(req, target)
    const publishedAt = new Date().toISOString()
    await writeRegistry(
      req.payload,
      req,
      target,
      registry,
      publishedVersionID,
      publishedAt,
    )

    return { publishedAt, publishedVersionID }
  })
}

export const unpublishContentLocale = async (req: PayloadRequest, target: PublicationTarget) => {
  if (!isActiveContentManager(req.user)) throw new Forbidden(req.t)

  return withPublicationTransaction(req, async () => {
    await acquirePublicationLock(req, target.collection, target.documentID, target.locale)
    const registry = await findPublicationRow(
      req,
      target.collection,
      target.documentID,
      target.locale,
    )
    if (!registry?.publishedVersionID) {
      throw new APIError('This locale has no published version.', 409)
    }

    await lockPublishedSnapshotMedia(req, target, registry)
    await writeRegistry(req.payload, req, target, registry, null, null)
    return { unpublished: true }
  })
}

const allowedCollections = new Set<PublicationCollection>(['news', 'projects', 'hubs', 'home'])
const allowedLocales = new Set<PublicationLocale>(['en', 'ar'])

const getRouteTarget = (req: PayloadRequest): PublicationTarget => {
  const params = req.routeParams as Record<string, string | undefined> | undefined
  const collection = params?.collection
  const rawDocumentID = params?.documentID
  const locale = params?.locale
  if (
    !collection ||
    !allowedCollections.has(collection as PublicationCollection) ||
    !locale ||
    !allowedLocales.has(locale as PublicationLocale)
  ) {
    throw new APIError('Invalid publication target.', 400)
  }

  if (collection === 'home') {
    if (rawDocumentID !== 'home') throw new APIError('Invalid Home identifier.', 400)
  } else if (!rawDocumentID || !/^[1-9]\d*$/.test(rawDocumentID)) {
    throw new APIError('Invalid document identifier.', 400)
  }

  return {
    collection: collection as PublicationCollection,
    documentID: rawDocumentID as string,
    locale: locale as PublicationLocale,
  }
}

export const publicationEndpoints = [
  {
    handler: async (req: PayloadRequest) => {
      const target = getRouteTarget(req)
      const result = await publishContentLocale(req, target)
      return Response.json(result)
    },
    method: 'post' as const,
    path: '/publication/:collection/:documentID/:locale/publish',
  },
  {
    handler: async (req: PayloadRequest) => {
      const target = getRouteTarget(req)
      const result = await unpublishContentLocale(req, target)
      return Response.json(result)
    },
    method: 'post' as const,
    path: '/publication/:collection/:documentID/:locale/unpublish',
  },
]
