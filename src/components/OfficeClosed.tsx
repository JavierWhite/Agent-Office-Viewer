import { Brand } from './Brand'
import './setup.css'

export function OfficeClosed() {
  return (
    <main className="setup-screen">
      <div className="setup-actions" role="status">
        <Brand />
        <h2>Agent Office is closed</h2>
        <p>The local server has been told to stop. You can close this tab. Start Agent Office again to return.</p>
      </div>
    </main>
  )
}
