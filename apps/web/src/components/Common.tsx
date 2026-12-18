import { useEffect, useRef, type ReactNode } from 'react'
import { UploadCloud, X } from 'lucide-react'
import type { UploadKind } from '@client'
import { zh } from '@staff/zh'
import { MAX_IMAGE_BYTES, uploadFormats } from '@staff/config'
import { useAction, useOperations } from '../operations'
import { uploadImage } from '../attachments'

interface CardProps { title: string; busy: boolean; close: () => void; children: ReactNode }
export function Sheet({ title, busy, close, children }: CardProps) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={title}
      onCancel={e => { e.preventDefault(); if (!busy) close() }}
      onClick={e => { if (!busy && e.target === e.currentTarget) close() }}>
      <section className="drawer">
        <div className="row">
          <h2>{title}</h2>
          <button aria-label={zh.close} disabled={busy} onClick={close}><X/></button>
        </div>
        {children}
      </section>
    </dialog>
  )
}
interface NoticeProps { error?: string; loading: boolean; reload: () => void }
export function QueryNotice({ error, loading, reload }: NoticeProps) {
  if (error) return <div role="alert" className="row">{error}<button onClick={reload}>{zh.retry}</button></div>
  return loading ? <p role="status">{zh.loading}</p> : null
}

interface UploadProps {
  kind: UploadKind
  label: string
  disabled: boolean
  onComplete: (ref: string) => void
  onBusy: (busy: boolean) => void
}
export function UploadButton({kind, label, onComplete, onBusy, disabled}: UploadProps) {
  const { api } = useOperations()
  const task = useAction()
  function select() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = uploadFormats.join(',')
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return
      if (!uploadFormats.includes(file.type) || !file.size || file.size > MAX_IMAGE_BYTES) {
        task.setError(zh.invalidFile)
        return
      }
      onBusy(true)
      void task.run(() => uploadImage(api, file, kind), onComplete).finally(() => onBusy(false))
    }
    input.click()
  }
  return (
    <div className="attachment">
      <button type="button" disabled={disabled || task.disabled} onClick={select}>
        <UploadCloud/>{task.busy ? zh.uploading : label}
      </button>
      <p>{zh.formats}</p>
      {task.error && <p role="alert">{task.error}</p>}
    </div>
  )
}
