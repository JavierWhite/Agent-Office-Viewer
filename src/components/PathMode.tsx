import './pathMode.css'

export function PathMode({ absolute, select }: { absolute: boolean; select: (value: boolean) => void }) {
  return (
    <div className="path-mode" role="group" aria-label="File paths">
      <span>Paths</span>
      <button type="button" aria-pressed={!absolute} onClick={() => select(false)}>Relative</button>
      <button type="button" aria-pressed={absolute} onClick={() => select(true)}>Absolute</button>
    </div>
  )
}
