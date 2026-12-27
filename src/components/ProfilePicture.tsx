import { useRef } from 'react'
import type { Agent } from '../types/agent'
import { Portrait } from './Portrait'
import { Icon } from './Icon'

export function ProfilePicture({ agent }: { agent: Agent }) {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button type="button" className="portrait-open" aria-label={'Enlarge portrait of ' + agent.name}
        onClick={() => dialog.current?.showModal()}>
        <Portrait agent={agent} size={76} />
        <Icon name="expand" size={16} />
      </button>
      <dialog ref={dialog} aria-label={agent.name + ' portrait'} className="panel portrait-dialog"
        onKeyDown={(event) => event.stopPropagation()}>
        <div className="panel-head">
          <h2>{agent.name}</h2>
          <button className="icon-btn" aria-label="Close portrait" onClick={() => dialog.current?.close()}>
            <Icon name="close" />
          </button>
        </div>
        <Portrait agent={agent} size={560} />
      </dialog>
    </>
  )
}
