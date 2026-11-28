import { useCallback, useEffect, useState } from 'react'
import { getStatementWithContent, type Statement } from '@commonality/sdk/conceptspace'
import {
  parseCombinatorStatement,
  type DisplayableDocument,
} from '@commonality/sdk/displayable-documents'
import type { IpfsCidV1 } from '@commonality/sdk/utils'
import { useMachinery } from '../../shared'

/** Loads a statement, its content, and (lazily) any combinator operand bodies. */
export function useStatementContent(statementCid: string | undefined) {
  const machinery = useMachinery()
  const [statement, setStatement] = useState<Statement | null>(null)
  const [content, setContent] = useState<DisplayableDocument | null>(null)
  const [referencedDocuments, setReferencedDocuments] = useState<Record<string, DisplayableDocument | null>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Operand reads outlive a navigation, so every write past an await is guarded:
  // a late resolve must not paint one statement's operands onto another.
  const load = useCallback(async (cancelled: () => boolean) => {
    if (!statementCid) return
    try {
      setLoading(true)
      setError(null)
      const result = await getStatementWithContent(machinery, statementCid as IpfsCidV1)
      if (cancelled()) return
      if (!result) {
        setError('Statement not found')
        setStatement(null)
        setContent(null)
        setReferencedDocuments({})
        return
      }
      setStatement(result.statement)
      setContent(result.content)
      const combinator = result.content ? parseCombinatorStatement(result.content) : null
      setReferencedDocuments({})
      if (combinator) {
        // Operand bodies fill in after the page paints. StatementRenderer
        // shows the CID until each read resolves.
        void Promise.all(combinator.operandCids.map(async (cid) => {
          let body: DisplayableDocument | null = null
          try {
            const operand = await getStatementWithContent(machinery, cid as IpfsCidV1)
            body = operand?.content ?? null
          } catch {
            body = null
          }
          if (cancelled()) return
          setReferencedDocuments((prev) => ({ ...prev, [cid]: body }))
        }))
      }
    } catch (err) {
      if (cancelled()) return
      setError(err instanceof Error ? err.message : 'Failed to load statement')
    } finally {
      if (!cancelled()) setLoading(false)
    }
  }, [machinery, statementCid])

  useEffect(() => {
    let cancelled = false
    void load(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [load])

  return { statement, setStatement, content, setContent, referencedDocuments, loading, error }
}
