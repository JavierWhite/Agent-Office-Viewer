import { randomUUID } from 'node:crypto'
import { atlas, crew, leads, staffingCandidates, type Member } from '../src/data/crew.ts'
import type { Recommendation, StaffingVote } from '../src/types/atlas.ts'
import { ask, enabled, inputText } from './dialogue.ts'
import { LocalTaskError, type Run } from './runner.ts'

function reason(value: unknown) {
  if (typeof value === 'string' && value.trim() && value.length <= 400)
    return value.replace(/\s+/g, ' ').trim()
}

function recommendation(answer: Record<string, unknown>): Recommendation | undefined {
  const why = reason(answer.reason)
  if (why && (answer.choice === 'keep' || answer.choice === 'remove'))
    return { choice: answer.choice, reason: why }
}

const choices = 'Return {"choice":"keep" or "remove","reason":"one short sentence"}.'

export class StaffingElection {
  state?: StaffingVote
  private controller?: AbortController

  get busy() {
    return !!this.controller
  }
  cancel(id: unknown) {
    if (!this.controller || !this.state || this.state.id !== id || this.controller.signal.aborted)
      throw new LocalTaskError('That vote is no longer running.')
    this.controller.abort()
  }
  decide(id: unknown, action: unknown, remove: (agent: string) => void) {
    const vote = this.state
    if (!vote || vote.id !== id || vote.status !== 'pending' ||
        vote.decision?.choice !== 'remove' || !vote.nominee ||
        (action !== 'approve' && action !== 'reject'))
      throw new LocalTaskError('That staffing recommendation is no longer pending.')
    if (action === 'approve') {
      if (!staffingCandidates(crew).some((a) => a.id === vote.nominee))
        throw new LocalTaskError('The nominee is no longer eligible. Reject this proposal.')
      // Keep the proposal pending on a write failure. Only the server-side nominee is actionable.
      remove(vote.nominee)
      vote.status = 'approved'
    } else vote.status = 'rejected'
  }
  start(by: unknown, priority: unknown, run: Run, publish: () => void) {
    const proposer = enabled(by)
    const focus = inputText(priority, 300)
    const candidates = staffingCandidates(crew)
    if (!candidates.length) throw new LocalTaskError('Each lead must keep at least one specialist.')
    if (this.busy || this.state?.status === 'pending')
      throw new LocalTaskError('Finish the current staffing vote first.')
    const vote: StaffingVote = {
      id: randomUUID(), by: proposer.id, priority: focus, started: Date.now(),
      status: 'running', active: proposer.id, ballots: [],
    }
    this.state = vote
    this.controller = new AbortController()
    return this.conduct(vote, candidates, proposer, run, this.controller.signal, publish)
  }
  private async conduct(
    vote: StaffingVote, candidates: Member[], proposer: Member, run: Run,
    signal: AbortSignal, publish: () => void,
  ) {
    try {
      publish()
      const priority = vote.priority
      const nomination = await ask(run, proposer,
        'Nominate one eligible specialist to stand down so the remaining team can prioritize this work. Consider lost capabilities and coverage. Return {"nominee":"exact eligible name","reason":"one short sentence"}.',
        { priority, eligible: candidates.map(({ name, role, department }) => ({ name, role, department })) },
        signal, ({ nominee, reason: why }) => {
          const person = candidates.find((a) => a.name === nominee || a.id === nominee)
          const rationale = reason(why)
          if (person && rationale) return { person, rationale }
        })
      signal.throwIfAborted()
      const { id, name, role, department } = nomination.person
      vote.nominee = id
      vote.reason = nomination.rationale
      const proposal = { priority, name, role, department, reason: vote.reason }
      for (const lead of leads) {
        signal.throwIfAborted()
        vote.active = lead.id
        publish()
        // No previous ballots or running tally in a lead's context.
        const voteCast = await ask(run, lead,
          'Independently assess this reversible staffing proposal for your department. Consider the priority, capacity and cost of losing this specialist. ' + choices,
          proposal, signal, recommendation)
        signal.throwIfAborted()
        vote.ballots.push({ by: lead.id, ...voteCast })
      }
      vote.active = atlas.id
      publish()
      const decision = await ask(run, atlas,
        'As orchestrator, weigh all lead votes against the priority and remaining coverage. Decide whether to keep this specialist or recommend removal for final human approval. ' + choices,
        { ...proposal, ballots: vote.ballots }, signal, recommendation)
      signal.throwIfAborted()
      vote.decision = decision
      vote.status = decision.choice === 'remove' ? 'pending' : 'retained'
    } catch (error) {
      vote.status = signal.aborted ? 'cancelled' : 'failed'
      if (!signal.aborted) vote.problem = error instanceof LocalTaskError
        ? error.message : 'The local model could not complete the vote. Start a new vote to retry.'
    } finally {
      vote.active = undefined
      this.controller = undefined
      publish()
    }
  }
}
