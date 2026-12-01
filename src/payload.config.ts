import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

import { Users } from './collections/Users'
import { Media } from './collections/Media'
import { News } from './collections/News'
import { Projects } from './collections/Projects'
import { Hubs } from './collections/Hubs'
import { PublicationRegistry } from './collections/PublicationRegistry'
import { Home } from './globals/Home'
import { publicationEndpoints } from './access/publicationService'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  collections: [Users, Media, News, Projects, Hubs, PublicationRegistry],
  globals: [Home],
  endpoints: publicationEndpoints,
  localization: {
    defaultLocale: 'en',
    defaultLocalePublishOption: 'active',
    fallback: false,
    locales: [
      { label: 'English', code: 'en', rtl: false },
      { label: 'Arabic', code: 'ar', rtl: true },
    ],
  },
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    push: false,
    pool: {
      connectionString: process.env.DATABASE_URL || '',
    },
  }),
  sharp,
  plugins: [],
})
