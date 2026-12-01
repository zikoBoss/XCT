import type { GlobalConfig } from 'payload'
import { Forbidden } from 'payload'
import { lockHomeMediaReferences } from '../access/media'
import { canManageContent, canManageContentField, isAdminField } from '../access/roles'
import {
  guardGlobalPublicationChange,
  guardGlobalPublicationOperation,
  lockHomePublication,
  isPublicationServiceContext,
  pinPublishedHomeSnapshot,
  readPublishedHome,
  readPublishedHomeVersions,
  restoreLegacyHomeLocalization,
  syncGlobalDraftPublication,
} from '../access/publication'

export const Home: GlobalConfig = {
  slug: 'home',
  admin: {
    components: {
      elements: {
        PublishButton: '@/components/PublicationButtons#PublishLocaleButton',
        UnpublishButton: '@/components/PublicationButtons#UnpublishLocaleButton',
      },
    },
  },
  access: {
    read: readPublishedHome,
    readVersions: readPublishedHomeVersions,
    update: canManageContent,
  },
  hooks: {
    afterChange: [syncGlobalDraftPublication],
    beforeChange: [
      lockHomePublication,
      lockHomeMediaReferences,
      guardGlobalPublicationChange,
      ({ context, data, originalDoc, req }) => {
        if (
          req.user?.role !== 'editor' ||
          req.user.isActive === false ||
          isPublicationServiceContext(context)
        ) {
          return data
        }

        if (data._status === 'published') {
          throw new Forbidden(req.t)
        }

        if (
          data._status !== undefined &&
          data._status !== 'draft' &&
          data._status !== originalDoc?._status
        ) {
          throw new Forbidden(req.t)
        }

        return data
      },
    ],
    beforeOperation: [
      ({ args, context, operation, req }) => {
        if (isPublicationServiceContext(context)) return

        if (
          operation === 'read' &&
          args?.draft === true &&
          (req.user?.isActive === false ||
            (req.user?.role !== 'admin' && req.user?.role !== 'editor'))
        ) {
          throw new Forbidden(req.t)
        }

        if (operation === 'update' && req.user?.role === 'editor') {
          if (args?.draft === false) {
            throw new Forbidden(req.t)
          }

          if (
            args?.data &&
            ('seo' in args.data ||
              'displaySettings' in args.data ||
              args.data._status === 'published')
          ) {
            throw new Forbidden(req.t)
          }
        }
      },
      guardGlobalPublicationOperation,
    ],
    beforeRead: [restoreLegacyHomeLocalization],
    afterRead: [pinPublishedHomeSnapshot],
  },
  versions: {
    drafts: true,
  },
  fields: [
    {
      name: 'hero',
      type: 'group',
      localized: true,
      access: {
        update: canManageContentField,
      },
      fields: [
        {
          name: 'title',
          type: 'text',
          required: true,
        },
        {
          name: 'summary',
          type: 'textarea',
          required: true,
        },
        {
          name: 'image',
          type: 'upload',
          relationTo: 'media',
        },
      ],
    },
    {
      name: 'featuredNews',
      type: 'relationship',
      relationTo: 'news',
      hasMany: true,
      access: {
        update: canManageContentField,
      },
    },
    {
      name: 'featuredProjects',
      type: 'relationship',
      relationTo: 'projects',
      hasMany: true,
      access: {
        update: canManageContentField,
      },
    },
    {
      name: 'featuredHubs',
      type: 'relationship',
      relationTo: 'hubs',
      hasMany: true,
      access: {
        update: canManageContentField,
      },
    },
    {
      name: 'quickLinks',
      type: 'array',
      access: {
        update: canManageContentField,
      },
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
      name: 'sectionOrder',
      type: 'array',
      access: {
        update: canManageContentField,
      },
      fields: [
        {
          name: 'section',
          type: 'select',
          required: true,
          options: [
            { label: 'News', value: 'news' },
            { label: 'Projects', value: 'projects' },
            { label: 'Hubs', value: 'hubs' },
          ],
        },
      ],
    },
    {
      name: 'seo',
      type: 'group',
      localized: true,
      access: {
        update: isAdminField,
      },
      fields: [
        {
          name: 'title',
          type: 'text',
        },
        {
          name: 'description',
          type: 'textarea',
        },
        {
          name: 'image',
          type: 'upload',
          relationTo: 'media',
        },
      ],
    },
    {
      name: 'displaySettings',
      type: 'group',
      access: {
        update: isAdminField,
      },
      fields: [
        {
          name: 'layout',
          type: 'select',
          defaultValue: 'standard',
          options: [
            { label: 'Standard', value: 'standard' },
            { label: 'Compact', value: 'compact' },
          ],
        },
        {
          name: 'showNews',
          type: 'checkbox',
          defaultValue: true,
        },
        {
          name: 'showProjects',
          type: 'checkbox',
          defaultValue: true,
        },
        {
          name: 'showHubs',
          type: 'checkbox',
          defaultValue: true,
        },
      ],
    },
  ],
}
