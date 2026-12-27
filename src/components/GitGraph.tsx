import { useState, useRef } from 'react'
import { revisionLanes } from '../engine/revisions'
import type { BranchGraph } from '../types/review'
import { savedZone } from './OfficeClock'
import './gitGraph.css'

const x = (i: number) => 15 + i * 18
const color = (i: number) => 'var(--rail-' + i % 5 + ')'
const short = (id: string) => id.slice(0, 8)

export function GitGraph({ graph }: { graph?: BranchGraph }) {
  const [branch, setBranch] = useState('')
  const [search, setSearch] = useState('')
  const [selected, select] = useState('')
  const list = useRef<HTMLOListElement>(null)
  if (!graph) return <p role="status" className="hr-muted">Graph unavailable. Refresh the project or open Changes &amp; history.</p>
  if (!graph.commits.length) return <p className="hr-muted">No commits yet. The first commit will start the graph.</p>
  const refKey = (ref: BranchGraph['refs'][number]) => (ref.remote ? 'remote/' : 'local/') + ref.name
  const tip = branch === 'HEAD' ? graph.head : graph.refs.find(ref => refKey(ref) === branch)?.hash
  const tipAvailable = !tip || graph.commits.some(commit => commit.hash === tip)
  const { rows, width } = revisionLanes(graph.commits, tipAvailable ? tip : undefined)
  const query = search.trim().toLowerCase()
  const matches = rows.filter(({commit}) => query && (commit.subject.toLowerCase().includes(query) ||
    commit.hash.startsWith(query)))
  const position = matches.findIndex(row => row.commit.hash === selected)
  const merges = rows.filter(r => r.commit.parents.length > 1).length
  const current = rows.find(row => row.commit.hash === selected)?.commit ?? rows[0].commit
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: savedZone() || undefined })
  const timestamp = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: savedZone() || undefined,
  })
  const has = (hash: string) => graph.commits.some(c => c.hash === hash)
  const inView = (hash: string) => rows.some(row => row.commit.hash === hash)
  const refs = (hash: string) => [
    ...(hash === graph.head ? ['HEAD'] : []),
    ...graph.refs.filter(r => r.hash === hash).map(r => r.name),
  ]
  function jump(hash: string, focus = true) {
    select(hash)
    const button = list.current?.querySelector<HTMLButtonElement>('[data-revision="' + hash + '"]')
    if (focus) button?.focus({ preventScroll: true })
    button?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function link(hash: string) {
    return inView(hash)
      ? <button type="button" className="hr-link" key={hash} onClick={() => jump(hash)}>{short(hash)}</button>
      : <code key={hash} title="Outside the displayed history">{short(hash)}</code>
  }
  return (
    <section className="revision-view" aria-label="Git branch graph">
      <div className="hr-heading">
        <h3>Branch graph</h3>
        <select aria-label="Branch history" value={tipAvailable && tip ? branch : ''} onChange={event => {
          setBranch(event.target.value)
          select('')
          setSearch('')
          list.current?.scrollTo(0, 0)
        }}>
          <option value="">All branches · {graph.refs.length}</option>
          {graph.head && has(graph.head) && <option value="HEAD">HEAD · current checkout</option>}
          {graph.refs.map(ref => (
            <option key={refKey(ref)} disabled={!has(ref.hash)} value={refKey(ref)}>
              {ref.remote ? 'Remote · ' : ''}{ref.name}{!has(ref.hash) && ' · outside preview'}
            </option>
          ))}
        </select>
      </div>
      <div className="hr-inline hr-muted">
        <span>{rows.length} {rows.length === 1 ? 'commit' : 'commits'}</span>
        <span>·</span><span>{merges} {merges === 1 ? 'merge' : 'merges'}</span>
        <span>·</span><span>{date.resolvedOptions().timeZone}</span>
      </div>
      <div className="revision-finder">
        <input type="search" aria-label="Find a commit by title or hash" placeholder="Find a commit by title or hash"
          value={search} onChange={e => setSearch(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && matches.length) {
              e.preventDefault()
              jump(matches[(position + 1) % matches.length].commit.hash, false)
            }
          }} />
        {query && <>
          <span role="status">{matches.length ? (position < 0 ? matches.length + ' found' : (position + 1) + ' of ' + matches.length) : 'No matches'}</span>
          <button type="button" className="hr-link" disabled={!matches.length}
            onClick={() => jump(matches[(position + 1) % matches.length].commit.hash)}>Next match</button>
        </>}
      </div>
      <div className="revision-key"><span>Commit</span><span>Merge</span><span>Rebase</span></div>
      <ol className="revision-list" ref={list}>
        {rows.map(({ commit, lane, through, edges, incoming }) => {
          const merge = edges.length > 1
          const rebase = graph.rebases.some(op => op.to === commit.hash)
          const badges = refs(commit.hash)
          const subject = merge ? commit.subject.replace(/^merge\s+/i, '') : commit.subject
          return (
            <li key={commit.hash}>
              <button type="button" style={{ minWidth: width + 179 }} data-revision={commit.hash} aria-pressed={current === commit}
                onClick={() => select(commit.hash)} title={commit.subject}>
                <svg width={width} height="54" aria-hidden="true" fill="none" strokeWidth="2.3">
                  {through.map(v => <path key={v} stroke={color(v)} d={'M'+x(v)+' 0V54'} />)}
                  {incoming && <path stroke={color(lane)} d={'M'+x(lane)+' 0V27'} />}
                  {edges.map((v, i) => (
                    <path key={i} stroke={color(i ? v : lane)} strokeDasharray={inView(commit.parents[i]) ? undefined : '3 3'}
                      d={`M${x(lane)} 27 C${x(lane)} 42 ${x(v)} 36 ${x(v)} 54`} />
                  ))}
                  {rebase
                    ? <path d={'M'+x(lane)+' 19l8 8-8 8-8-8Z'} stroke={color(lane)} fill="var(--paper)" />
                    : <circle cx={x(lane)} cy={27} r={merge ? 6 : 4} stroke={color(lane)}
                        fill={merge ? 'var(--paper)' : color(lane)} />}
                  {merge && <circle cx={x(lane)} cy={27} r="2.25" fill={color(lane)} />}
                </svg>
                <span className="revision-title">
                  <span>
                    {merge && <b>Merge </b>}{rebase && <b>Rebase </b>}{subject}
                  </span>
                  <span className="revision-meta">
                    {badges.length > 0 && <strong>{badges.join(' · ')}</strong>}
                    <code>{short(commit.hash)}</code>
                    <time dateTime={new Date(commit.at).toISOString()}>{date.format(commit.at)}</time>
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      <div aria-live="polite" className="revision-info">
        <strong>{current.subject}</strong>
        <div className="hr-muted">{timestamp.format(current.at)} · <code>{current.hash}</code></div>
        <div className="hr-inline">
          {refs(current.hash).map((ref, n) => <span key={n} className="chip">{ref}</span>)}
          {current.parents.length ? (current.parents.length > 1 ? 'Merge parents' : 'Parent') : 'Root commit'}
          {current.parents.map(link)}
        </div>
      </div>
      {graph.limited && <p className="hr-muted">Partial history. This preview includes up to 100 commits and 64 branch tips. Dashed lines continue outside it.</p>}
      {graph.rebases.length ? (
        <details className="revision-rebases">
          <summary>Local rebases · {graph.rebases.length}</summary>
          <p className="hr-muted">Recent completed operations from the local HEAD reflog, across all branches.</p>
          {graph.rebases.map((op, i) => (
            <div key={i} className="hr-inline">
              <time>{timestamp.format(op.at)}</time>
              {op.from && <>From {link(op.from)}</>}{op.onto && <>onto {link(op.onto)}</>}result {link(op.to)}
            </div>
          ))}
        </details>
      ) : <p className="hr-muted">{graph.reflog ? 'No completed rebases in the available local HEAD reflog.' :
        'Local HEAD reflog unavailable. Rebase history cannot be verified.'}</p>}
    </section>
  )
}
