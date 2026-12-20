import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { ApiError, ErrorCode, errorText, type StaffClient } from '@client'
import { zh } from '@staff/zh'

// Exclude credentials and session management from all child screens.
export function toolsFor(client: StaffClient) {
  const {
    knowledge, article, searchKnowledge, createFolder, updateFolder, deleteFolder, createArticle, updateArticle, deleteArticle,
    categories, createCategory, updateCategory, deleteCategory,
    catalog, stockLedger, publish, adjustStock, editSku, createBean, updateBean,
    upload, readFile, ocr, employees, inviteStaff, reports, newExport, getExport,
    invite, staffPayment, staffParcel,
  } = client
  return Object.freeze({
    knowledge, article, searchKnowledge, createFolder, updateFolder, deleteFolder, createArticle, updateArticle, deleteArticle,
    categories, createCategory, updateCategory, deleteCategory,
    catalog, stockLedger, publish, adjustStock, editSku, createBean, updateBean,
    upload, readFile, ocr, employees, inviteStaff, reports, newExport, getExport,
    invite, staffPayment, staffParcel,
  })
}
export type Operations = ReturnType<typeof toolsFor>
interface Scope {
  api: Operations
  offline: boolean
  refreshId: number
  expire: () => void
}
export const OperationsContext = createContext<Scope | undefined>(undefined)
export function useOperations() {
  const context = useContext(OperationsContext)
  if (!context) throw new Error(zh.apiMissing)
  return context
}

function isExpired(error: unknown) {
  return error instanceof ApiError && error.code === ErrorCode.Unauthorized
}

// The dependency key is the resource identity (including filters), never the result.
export function useQuery<T>(query: () => Promise<T>, key = '') {
  const { refreshId, expire } = useOperations()
  const [revision, setRevision] = useState(0)
  const [value, setValue] = useState<{ key: string; data?: T; error?: string }>()
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let live = true
    setLoading(true)
    query().then(data => {
      if (live) setValue({key, data})
    }, error => {
      if (!live) return
      if (isExpired(error)) expire()
      else setValue({key, error: errorText(error)})
    }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [key, revision, refreshId])
  const current = value?.key === key ? value : undefined
  return {
    data: current?.data, error: current?.error, loading: loading || !current,
    reload: () => setRevision(n => n + 1),
  }
}

export function useAction() {
  const { offline, expire } = useOperations()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const live = useRef(false)
  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])
  async function run<T>(task: () => Promise<T>, accept: (data: T) => void) {
    if (lock.current || offline || !live.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const result = await task()
      if (live.current) accept(result)
    } catch (cause) {
      if (!live.current) return
      if (isExpired(cause)) expire()
      else setError(errorText(cause))
    } finally {
      lock.current = false
      if (live.current) setBusy(false)
    }
  }
  return { busy, disabled: busy || offline, error, setError, run }
}
