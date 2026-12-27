import { useState } from 'react'
import { displayPath } from '../engine/revisions'
import { Icon } from './Icon'

export function ReviewPath({ root, path = '', absolute = false }: { root: string; path?: string; absolute?: boolean }) {
  const [state, setState] = useState<'copied' | 'unavailable'>()
  const full = displayPath(root, path, absolute)
  async function copy() {
    try {
      await navigator.clipboard.writeText(full)
      setState('copied')
    } catch {
      setState('unavailable')
    }
  }
  return (
    <div className="hr-path">
      <code dir="ltr">{full}</code>
      <button
        type="button"
        className="hr-link"
        aria-label={'Copy path for ' + (path || 'project root')}
        onClick={() => void copy()}
        onBlur={() => setState(undefined)}
      >
        {state === 'copied' && <Icon name="check" size={14} />}
        <span role="status">
          {state === 'copied' ? 'Copied' : state === 'unavailable' ? 'Select path to copy' : 'Copy'}
        </span>
      </button>
    </div>
  )
}
