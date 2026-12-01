import type { CollectionConfig } from 'payload'
import {
  assignEditorAsAuthor,
  canManageContent,
  canSetAuthor,
} from '../access/roles'
import { lockNewsMediaReferences, lockNewsMediaReferencesBeforeDelete } from '../access/media'
import {
  guardPublicationChange,
  guardPublicationOperation,
  lockPublicationDocument,
  pinPublishedCollectionSnapshot,
  readPublishedContent,
  readPublishedNewsVersions,
  removePublicationOnDelete,
  syncDraftPublication,
} from '../access/publication'

export const News: CollectionConfig = {
  slug: 'news',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'category', '_status', 'publishedAt'],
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
    read: readPublishedContent,
    readVersions: readPublishedNewsVersions,
    update: canManageContent,
  },
  versions: {
    drafts: true,
  },
  hooks: {
    beforeChange: [
      guardPublicationChange,
      lockPublicationDocument,
      lockNewsMediaReferences,
      assignEditorAsAuthor,
    ],
    beforeDelete: [removePublicationOnDelete('news'), lockNewsMediaReferencesBeforeDelete],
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
      name: 'content',
      type: 'richText',
      localized: true,
    },
    {
      name: 'category',
      type: 'select',
      required: true,
      options: [
        {
          label: 'Announcement',
          value: 'announcement',
        },
        {
          label: 'Update',
          value: 'update',
        },
        {
          label: 'Event',
          value: 'event',
        },
      ],
    },
    {
      name: 'cover',
      type: 'upload',
      relationTo: 'media',
    },
    {
      name: 'relatedProjects',
      type: 'relationship',
      relationTo: 'projects',
      hasMany: true,
    },
    {
      name: 'relatedHubs',
      type: 'relationship',
      relationTo: 'hubs',
      hasMany: true,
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
    {
      name: 'publishedAt',
      type: 'date',
      admin: {
        position: 'sidebar',
      },
    },
  ],
}
