'use client'

import { useState } from 'react'
import { useAuth, useConfig, useDocumentInfo, useLocale } from '@payloadcms/ui'

const PublicationButton = ({ action }: { action: 'publish' | 'unpublish' }) => {
  const { config } = useConfig()
  const documentInfo = useDocumentInfo()
  const locale = useLocale()
  const { user } = useAuth()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const collection = documentInfo.collectionSlug ?? documentInfo.globalSlug
  const id = documentInfo.globalSlug === 'home' ? 'home' : documentInfo.id
  const allowed =
    user?.isActive !== false &&
    (user?.role === 'admin' || user?.role === 'editor') &&
    collection &&
    id !== undefined &&
    (locale.code === 'en' || locale.code === 'ar')

  if (!allowed) return null

  const onClick = async () => {
    if (action === 'unpublish' && !window.confirm('Unpublish this locale?')) return

    setBusy(true)
    setMessage('')
    try {
      const apiRoute = config.routes.api.replace(/\/$/, '')
      const response = await fetch(
        `${apiRoute}/publication/${collection}/${id}/${locale.code}/${action}`,
        { method: 'POST', credentials: 'include' },
      )
      if (!response.ok) {
        const detail = await response.text()
        throw new Error(detail || `Request failed with status ${response.status}.`)
      }

      documentInfo.setHasPublishedDoc(action === 'publish')
      setMessage(action === 'publish' ? 'Locale published.' : 'Locale unpublished.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Publication request failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <button disabled={busy} onClick={onClick} type="button">
        {busy
          ? 'Please wait...'
          : action === 'publish'
            ? `Publish ${locale.code.toUpperCase()}`
            : `Unpublish ${locale.code.toUpperCase()}`}
      </button>
      {message ? <span role="status">{message}</span> : null}
    </div>
  )
}

export const PublishLocaleButton = () => <PublicationButton action="publish" />
export const UnpublishLocaleButton = () => <PublicationButton action="unpublish" />
