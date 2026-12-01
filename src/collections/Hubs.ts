import type { CollectionConfig } from 'payload'
import {
  assignEditorAsAuthor,
  canManageContent,
  canSetAuthor,
} from '../access/roles'
import { lockHubMediaReferences, lockHubMediaReferencesBeforeDelete } from '../access/media'
import {
  guardPublicationChange,
  guardPublicationOperation,
  lockPublicationDocument,
  pinPublishedCollectionSnapshot,
  readPublishedHubs,
  readPublishedHubVersions,
  removePublicationOnDelete,
  syncDraftPublication,
} from '../access/publication'

export const Hubs: CollectionConfig = {
  slug: 'hubs',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', '_status', 'updatedAt'],
    components: {
      edit: {
        PublishButton: '@/components/PublicationButtons#PublishLocaleButton',
        UnpublishButton: '@/components/PublicationButtons#UnpublishLocaleButton',
      },
    },
  },
  access: {
    create: canManageContent,
    delete: canManageContent,
    read: readPublishedHubs,
    readVersions: readPublishedHubVersions,
    update: canManageContent,
  },
  versions: {
    drafts: true,
  },
  hooks: {
    beforeChange: [
      guardPublicationChange,
      lockPublicationDocument,
      lockHubMediaReferences,
      assignEditorAsAuthor,
    ],
    beforeDelete: [removePublicationOnDelete('hubs'), lockHubMediaReferencesBeforeDelete],
    beforeOperation: [guardPublicationOperation],
    beforeRead: [pinPublishedCollectionSnapshot],
    afterChange: [syncDraftPublication],
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
      localized: true,
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      localized: true,
    },
    {
      name: 'summary',
      type: 'textarea',
      required: true,
      localized: true,
    },
    {
      name: 'description',
      type: 'richText',
      localized: true,
    },
    {
      name: 'image',
      type: 'upload',
      relationTo: 'media',
    },
    {
      name: 'links',
      type: 'array',
      fields: [
        {
          name: 'label',
          type: 'text',
          required: true,
        },
        {
          name: 'url',
          type: 'text',
          required: true,
        },
      ],
    },
    {
      name: 'author',
      type: 'relationship',
      relationTo: 'users',
      required: true,
      access: {
        create: canSetAuthor,
        update: canSetAuthor,
      },
      admin: {
        position: 'sidebar',
      },
    },
  ],
}
