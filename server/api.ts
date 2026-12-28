import { readCharacters } from './characters.ts'
import { productionStatus } from './production.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { nativeSource, ranges, sourceNames, type Range } from '../src/types/feed.ts'
import { leads, staffing } from '../src/data/crew.ts'
import { usageScope } from './usageEvents.ts'
import { OfficeSessions } from './officeSession.ts'
import { readFeed, readHistory } from './feed.ts'
import { Dispatch } from './dispatch.ts'
import { approveWorkflow, inspectWorkflow } from './projectWorkflow.ts'
import { inspectProject, pickFolder, projectSpec } from './projectTests.ts'
import { availableModels, checkModel, LocalTaskError } from './runner.ts'
import { object, parse } from './session.ts'
import { ServiceRegistry } from './services.ts'
import { HumanReview } from './review.ts'

export const historyPath = () =>
  join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'AgentOffice')
const allowed = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/
export function permitted(req: IncomingMessage) {
  const host = req.headers.host ?? ''
  return (
    allowed.test(host) &&
    req.headers['x-agent-office'] === '1' &&
    (req.headers.origin === 'http://' + host || (!req.headers.origin && req.method === 'GET')) &&
    (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin')
  )
}

const localOffice = () => new Dispatch(historyPath())
export function createApi(
  getOffice = localOffice,
  probe = checkModel,
  getRegistry = () => new ServiceRegistry(getOffice === localOffice ? historyPath() : undefined),
) {
  const sessions = new OfficeSessions(getOffice === localOffice ? historyPath() : undefined)
  let readingHistory = false
  let registry: ServiceRegistry | undefined
  const review = new HumanReview()
  let desk: Dispatch | undefined
  let sweep: NodeJS.Timeout | undefined
  function start() {
    if (!desk) {
      desk = getOffice === localOffice ? new Dispatch(historyPath(), undefined, !sessions.state.history) : getOffice()
      sessions.attach(desk)
    }
    sweep ??= setInterval(() => desk?.sweep(), 10_000).unref()
    return desk
  }
  let lastProbe = 0
  let problem: string | undefined
  let installedModels: string[] | undefined
  let refreshing: Promise<void> | undefined
  async function availability() {
    if (Date.now() - lastProbe < 15000) return
    let detected: string[] | undefined
    refreshing ??= probe(models => { detected = models })
      .then((result) => {
        installedModels = detected
        problem = result
        lastProbe = Date.now()
      })
      .finally(() => {
        refreshing = undefined
      })
    await refreshing
  }
  async function serve(req: IncomingMessage, res: ServerResponse, next: () => void) {
    function ensureCurrentSession() {
      if (sessions.scope !== usageScope.getStore())
        throw new LocalTaskError('Session options changed. Check them before starting.')
    }
    const route = req.url ?? ''
    if (!route.startsWith('/api/')) return next()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json')
    const respond = (code: number, body: unknown) => {
      res.writeHead(code).end(JSON.stringify(body))
    }
    if (!permitted(req)) return respond(403, { error: 'Local requests only.' })
    try {
      const url = new URL(route, 'http://localhost')
      if (url.pathname === '/api/characters') {
        if (req.method !== 'GET') return respond(405, { error: 'Expected GET.' })
        try { return respond(200, await readCharacters()) }
        catch { return respond(503, {error:'Character registry unavailable or inconsistent.'}) }
      }
      if (url.pathname === '/api/production') {
        if (req.method !== 'GET') return respond(405, { error: 'Expected GET.' })
        return respond(200, await productionStatus())
      }
      if (url.pathname === '/api/system') {
        if (req.method !== 'GET') return respond(405, { error: 'Expected GET.' })
        const { system, revision, started } = sessions.state
        if (!system) return respond(403, { error: 'System reports are off.' })
        return respond(200, { revision, started, ...sessions.system.report() })
      }
      if (url.pathname === '/api/usage' && req.method === 'GET') {
        const read = sessions.readUsage
        const report = await read()
        if (read !== sessions.readUsage) return respond(409, { error: 'Session changed. Refresh usage.' })
        return respond(200, report)
      }
      const history = url.pathname === '/api/office/history'
      if (history && req.method !== 'GET') return respond(405, { error: 'Expected GET.' })
      if ((history || url.pathname === '/api/office') && req.method === 'GET') {
        const range = url.searchParams.get('range') || 'day'
        if (!Object.hasOwn(ranges, range)) return respond(400, { error: 'Invalid range.' })
        const selected = url.searchParams.get('sources')?.split(',').filter(Boolean)
        const enabled = sourceNames.filter(name => !selected || selected.includes(name))
        if (selected && selected.length !== enabled.length) return respond(400, {error:'Invalid feed sources.'})
        if (history) {
          const sources = enabled.filter(nativeSource)
          if (!url.searchParams.get('range') || !selected || !sources.length || sources.length !== enabled.length ||
              url.searchParams.getAll('sources').length !== 1 || url.searchParams.getAll('range').length !== 1)
            return respond(400, { error: 'Choose a time window and enabled session sources.' })
          if (readingHistory) return respond(409, { error: 'Another snapshot is in progress. Try again shortly.' })
          readingHistory = true
          try {
            const snapshot = await readHistory(range as Range, sources)
            if (!res.destroyed) respond(200, snapshot)
          } finally {
            readingHistory = false
          }
          return
        }
        return respond(200, await readFeed(range as Range, undefined, undefined, enabled))
      }
      if (!['/api/atlas', '/api/project', '/api/services', '/api/session'].includes(url.pathname))
        return respond(404, { error: 'Unknown endpoint.' })
      if (url.pathname === '/api/services' && req.method !== 'POST') return respond(405, { error: 'Expected POST.' })
      const office = start()
      if (req.method === 'GET' && url.pathname === '/api/session') return respond(200, sessions.state)
      if (req.method === 'GET' && url.pathname === '/api/atlas') {
        await availability()
        if (res.destroyed) return
        registry ??= getRegistry()
        const services = registry
        const state = (localRuns = office.localRuns) => ({
          session: sessions.state,
          profileEditing: true,
          installedModels,
          toolAccess: office.tools.snapshot(),
          idleCleanup: office.idleState(),
          services: services.snapshot(),
          agents: staffing(office.missions[0], office.chatAgent ?? office.election.state?.active).map((agent) => {
            const run = localRuns.find(item => item.agentId === agent.id)
            return {
              ...agent, voice: undefined, harness: run?.harness ?? agent.harness,
              tool: office.chatAgent || office.election.busy ? undefined : run?.harness ?? agent.tool,
            }
          }),
          chatAgent: office.chatAgent,
          localRuns,
          retryableTask: office.retryableTask,
          roster: office.roster,
          archived: sessions.restoredReview ? [] : office.archived,
          missions: sessions.restoredReview ? office.missions.slice(0, 1) : office.missions,
          vote: office.election.state,
          ready: !problem,
          problem,
        })
        if (req.headers.accept !== 'application/x-ndjson') return respond(200, state())
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'X-Accel-Buffering': 'no' })
        function send() {
          if (!res.destroyed) res.write(JSON.stringify(state()) + '\n')
        }
        const unsubscribe = office.subscribe(send)
        const leave = sessions.subscribe(send)
        const stopWatching = services.subscribe(send)
        send()
        const interval = setInterval(async () => {
          const was = problem
          const previousModels = installedModels?.join()
          await availability()
          if (was !== problem || previousModels !== installedModels?.join()) send()
          else if (!res.destroyed) res.write('\n')
        }, 15000)
        res.on('close', () => {
          leave()
          unsubscribe()
          stopWatching()
          clearInterval(interval)
        })
        return
      }
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
        return respond(405, { error: 'Expected JSON.' })
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > 32000) return respond(413, { error: 'Task too long.' })
      }
      const data = parse(body)
      if (url.pathname === '/api/session') {
        if (data.action === 'open' && Object.keys(data).length === 2)
          return respond(200, sessions.open(office, data.window))
        return respond(200, sessions.update(office, data))
      }
      if (data.retryLocal !== undefined) {
        if (url.pathname !== '/api/atlas' || Object.keys(data).length !== 1 || typeof data.retryLocal !== 'string')
          return respond(400, { error: 'Send a single local retry request.' })
        if (office.retryableTask !== data.retryLocal) return respond(409, { error: 'Retry unavailable. Start a fresh local task.' })
        const issue = await probe()
        if (res.destroyed) return
        if (issue) return respond(503, { error: issue })
        const previous = office.missions[0]
        ensureCurrentSession()
        const run = office.retryLocal(data.retryLocal)
        if (office.missions[0] === previous) await run
        else void run.catch(() => console.error('Unable to save Atlas task history.'))
        return respond(202, { id: office.missions[0].id })
      }
      if (data.toolAccess !== undefined || data.idleCleanup !== undefined) {
        if (url.pathname !== '/api/atlas' || Object.keys(data).length !== 1)
          return respond(400, { error: 'Send a single office action.' })
        if (data.toolAccess !== undefined) await office.changeAccess(data.toolAccess)
        else office.configureCleanup(data.idleCleanup)
        return respond(200, {})
      }
      if (url.pathname === '/api/services') {
        registry ??= getRegistry()
        return respond(200, registry.change(data))
      }
      if (url.pathname === '/api/project') {
        if (data.action === 'overview') {
          const info = await review.overview(data.path, historyPath())
          return respond(200, { ...info, workflow: inspectWorkflow(info.path) })
        }
        if (data.action === 'terminal') {
          const abort = new AbortController()
          const cancel = () => abort.abort()
          res.once('close', cancel)
          try {
            const result = await review.terminal(data, historyPath(), abort.signal)
            if (!res.destroyed) respond(200, result)
          } finally {
            res.off('close', cancel)
          }
          return
        }
        if (data.action === 'pick') {
          const path = await pickFolder()
          return respond(200, path ? inspectProject(path, historyPath()) : null)
        }
        if (data.action === 'inspect') return respond(200, inspectProject(data.path, historyPath()))
        if (typeof data.id === 'string') {
          if (data.action === 'screen' && typeof data.agent === 'string')
            return respond(200, office.screen(data.id, data.agent, data.absolute === true))
          if (data.action === 'review') {
            const proposal = office.review(data.id)
            if (proposal.workflowRevision) {
              try {
                proposal.workflowChanged = inspectWorkflow(proposal.path).revision !== proposal.workflowRevision
              } catch {
                // Keep rejection available even if the project is no longer readable.
                proposal.workflowChanged = true
              }
            }
            return respond(200, proposal)
          }
          if ((data.action === 'apply' || data.action === 'reject') && typeof data.token === 'string') {
            try {
              office.decide(data.id, data.token, data.action)
            } finally {
              sessions.reviewEnded(office)
            }
            return respond(200, {})
          }
        }
        return respond(400, { error: 'Invalid project action.' })
      }
      if (data.chat !== undefined || data.vote !== undefined) {
        if (Object.keys(data).length !== 1) return respond(400, { error: 'Send one action at a time.' })
        if (data.chat !== undefined) {
          if (sessions.restoredReview)
            throw new LocalTaskError('Resolve the recovered review before starting a chat.')
          const { agent, message, clear } = object(data.chat)
          if (clear === true && message === undefined) {
            office.clearChat(agent)
            return respond(200, {})
          }
          if (clear !== undefined || typeof message !== 'string')
            return respond(400, { error: 'Invalid chat action.' })
          const abort = new AbortController()
          const cancel = () => abort.abort()
          res.once('close', cancel)
          try {
            const issue = await probe()
            if (res.destroyed) return
            if (issue) return respond(503, { error: issue })
            ensureCurrentSession()
            const result = await office.chat(agent, message, abort.signal)
            if (!res.destroyed) respond(200, result)
          } finally {
            res.off('close', cancel)
          }
          return
        }
        const { action, id, by, priority } = object(data.vote)
        if (action === 'start') {
          const issue = await probe()
          if (res.destroyed) return
          if (issue) return respond(503, { error: issue })
          ensureCurrentSession()
          void office.vote(by, priority).catch(() => console.error('Unable to publish the staffing vote.'))
          return respond(202, { id: office.election.state?.id })
        }
        if (action === 'cancel') office.election.cancel(id)
        else if (action === 'approve' || action === 'reject') office.decideVote(id, action)
        else return respond(400, { error: 'Invalid staffing action.' })
        return respond(200, {})
      }
      if (data.history !== undefined) {
        if (sessions.restoredReview) throw new LocalTaskError('Resolve the pending review before editing history.')
        office.changeHistory(data.history)
        return respond(200, {})
      }
      if (data.roster !== undefined) {
        office.changeRoster(data.roster)
        return respond(200, {})
      }
      if (typeof data.swarmTask === 'string')
        return office.swarm(data.swarmTask)
          ? respond(202, {})
          : respond(409, { error: 'Swarm is available while the team is working on this task.' })
      if (typeof data.cancel === 'string')
        return office.cancel(data.cancel) ? respond(200, {}) : respond(409, { error: 'Task already ended.' })
      const choice = data.leads ?? []
      const task = typeof data.task === 'string' ? data.task.trim() : ''
      if (
        !task ||
        task.length > 6000 ||
        !Array.isArray(choice) ||
        (data.gptAtlas !== undefined && typeof data.gptAtlas !== 'boolean') ||
        (data.efficientLeads !== undefined && typeof data.efficientLeads !== 'boolean') ||
        (data.rounds !== undefined && typeof data.rounds !== 'boolean') ||
        (data.swarm !== undefined && typeof data.swarm !== 'boolean') ||
        (data.full !== undefined && typeof data.full !== 'boolean') ||
        new Set(choice).size !== choice.length ||
        choice.some((id) => !leads.some((a) => a.id === id))
      )
        return respond(400, { error: 'Choose valid leads and a task up to 6,000 characters.' })
      const issue = await probe()
      if (res.destroyed) return
      if (issue) return respond(503, { error: issue })
      if (office.busy)
        return respond(409, { error: 'Atlas is busy. Finish the task, chat or vote first.' })
      if (office.missions[0]?.status === 'review')
        return respond(409, {
          error: 'Review pending changes in the task feed before starting another task.',
        })
      const project = data.project === undefined ? undefined : projectSpec(data.project, historyPath())
      const models = data.gptAtlas === true ? await availableModels() : undefined
      if (res.destroyed) return
      if (data.workflow !== undefined && !project)
        throw new LocalTaskError('Attach a project to use a workflow.')
      const guide = project ? approveWorkflow(project.path, data.workflow, data.gptAtlas === true) : ''
      ensureCurrentSession()
      const previous = office.missions[0]
      const taskRun = office.start(task, choice, data.full === true, project, data.swarm === true, models,
        data.rounds === true, data.efficientLeads === undefined ? sessions.state.efficientLeads : data.efficientLeads === true,
        guide, project ? object(data.workflow).revision as string : undefined)
      if (office.missions[0] === previous) await taskRun
      else void taskRun.catch(() => console.error('Unable to save Atlas task history.'))
      return respond(202, { id: office.missions[0].id })
    } catch (e) {
      if (res.destroyed) return
      if (!res.headersSent && e instanceof LocalTaskError) return respond(409, { error: e.message })
      if (!res.headersSent) respond(500, { error: 'The local office could not complete this request.' })
      else res.end()
    }
  }
  function scoped(req: IncomingMessage, res: ServerResponse, next: () => void) {
    return usageScope.run(sessions.scope, () => serve(req, res, next))
  }
  return Object.assign(scoped, { start, busy: () => desk?.sessionLocked ?? false, close: () => {
    clearInterval(sweep)
    desk?.tools.close()
    sessions.system.setActive(false)
    registry?.close()
  } })
}
