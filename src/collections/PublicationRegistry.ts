import type { CollectionConfig } from 'payload'
import { canManageContent } from '../access/roles'
import { requirePublicationServiceContext } from '../access/publication'

export const PublicationRegistry: CollectionConfig = {
  slug: 'publication-registry',
  admin: {
    hidden: true,
    useAsTitle: 'documentID',
  },
  access: {
    create: canManageContent,
    delete: () => false,
    read: () => false,
    update: canManageContent,
  },
  hooks: {
    beforeOperation: [requirePublicationServiceContext],
  },
  indexes: [{ fields: ['collection', 'documentID', 'locale'], unique: true }],
  fields: [
    {
      name: 'collection',
      type: 'select',
      required: true,
      options: ['news', 'projects', 'hubs', 'home'],
    },
    {
      name: 'documentID',
      type: 'text',
      required: true,
    },
    {
      name: 'locale',
      type: 'select',
      required: true,
      options: ['en', 'ar'],
    },
    {
      name: 'publishedVersionID',
      type: 'text',
    },
    {
      name: 'publishedAt',
      type: 'date',
    },
    {
      name: 'draftVersionID',
      type: 'text',
    },
    {
      name: 'draftUpdatedAt',
      type: 'date',
    },
  ],
}
