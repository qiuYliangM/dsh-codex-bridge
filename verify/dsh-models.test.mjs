import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chooseDshModel, dshModels, setDshModel } from '../src/dsh-models.js'
import { runTool } from '../src/tools.js'
import { DshAdapter } from '../src/adapters.js'

const catalog = {
  default: { provider: 'a', model: 'same' },
  routableProviders: ['a', 'b'],
  groups: ['a', 'b', 'disabled'].map(id => ({ id, models: [
    { id: 'same', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }], defaultEffort: 'low' } },
    { id: 'plain' },
  ] })),
}
const models = dshModels(catalog)
test('DSH selects only routable providers and rejects ambiguous IDs or invalid effort', async () => {
  assert.equal(models.length, 4)
  assert.throws(() => chooseDshModel(models, { model: 'same' }), /多个服务商/)
  assert.throws(() => chooseDshModel(models, { provider: 'a' }), /同时指定/)
  assert.throws(() => chooseDshModel(models, { model: 'plain', provider: 'a', reasoningEffort: 'high' }), /不支持/)
  assert.deepEqual(chooseDshModel(models, { reasoningEffort: 'high' }), { provider: 'a', model: 'same', reasoningEffort: 'high' })
  assert.deepEqual(chooseDshModel(models, { model: 'plain', provider: 'b' }), { provider: 'b', model: 'plain' })
  const adapter = new DshAdapter()
  adapter.client = () => ({ call: async method => { assert.equal(method, 'models/catalog'); return catalog } })
  assert.deepEqual((await runTool('dsh', 'peer_models', {}, { adapter })).models, models)
  await assert.rejects(adapter.createSession({}, { model: 'same' }), /多个服务商/)
  await assert.rejects(runTool('codex', 'peer_set_model', { provider: 'a' }), /未知参数/)
})

test('DSH rechecks workspace, archive, busy state and model after asynchronous validation', async () => {
  for (const change of ['moved', 'archived', 'running', 'queue', 'changed', 'cancelled']) {
    const abort = new AbortController()
    const selection = { provider: 'a', model: 'same' }
    let writes = 0
    const agent = { id: 's', model: { current: () => selection, select: () => writes++ }, inbox: { nextTurn: [], nextStep: [] } }
    const workspace = { sessionIds: ['s'] }
    const services = {
      agents: { get: () => agent },
      workspaceRegistry: { get: () => workspace, archivedSessionIds: [] },
      sessionController: { resolveAgent: async () => ({ agent }), agents: { serializeImageAdmission: (_, fn) => fn() } },
      llm: { isModelInCatalog: async () => true, async resolveCallConfig() {
        if (change === 'moved') workspace.sessionIds = []
        if (change === 'archived') services.workspaceRegistry.archivedSessionIds.push('s')
        if (change === 'running') agent.status = 'running'
        if (change === 'queue') agent.inbox.nextTurn.push({})
        if (change === 'changed') selection.provider = 'b'
        if (change === 'cancelled') abort.abort()
      } },
    }
    await assert.rejects(setDshModel({ get: key => services[key] }, { workspaceId: 'w', sessionId: 's' }, { reasoningEffort: 'high' }, models, abort.signal))
    assert.equal(writes, 0, change)
  }
})

function fixture() {
  let current = { provider: 'a', model: 'same', reasoningEffort: 'low' }
  const calls = []
  const agent = { id: 's', model: { current: () => current, select: value => { calls.push('select'); current = value } },
    inbox: { nextTurn: [], nextStep: [] } }
  const services = {
    agentDefaultModel: { currentSelection: () => current },
    agents: { get: () => agent },
    workspaceRegistry: { get: () => ({ sessionIds: ['s'] }), archivedSessionIds: [] },
    sessionController: { resolveAgent: async () => ({ agent }), agents: { serializeImageAdmission: (_, fn) => fn() } },
    llm: { isModelInCatalog: async () => true, resolveCallConfig: async () => {} },
  }
  const adapter = new DshAdapter({ ctx: { get: key => services[key] } })
  adapter.client = () => ({
    baseline: async () => ({ items: [{ workspaceId: 'w', sessionIds: ['s'] }] }),
    call: async method => {
      calls.push(method)
      if (method === 'models/catalog') return catalog
      if (method === 'session/list') return { items: [{ sessionId: 's', blank: true, projections: { values: { modelSelection: { next: null } } } }] }
      return { sessionId: 's' }
    },
  })
  return { adapter, services, calls, current }
}

test('effort-only updates reject a provider change before agent resolution', async () => {
  const { adapter, calls } = fixture()
  await assert.rejects(adapter.setModel({ workspaceId: 'w', sessionId: 's', model: 'same', provider: 'b' },
    { reasoningEffort: 'high' }), /变化/)
  assert.ok(!calls.includes('select'))
})

test('model creation checks host support and call configuration before creating or renaming', async () => {
  for (const failure of ['missing', 'rejected']) {
    const { adapter, services, calls } = fixture()
    if (failure === 'missing') delete services.sessionController
    else services.llm.resolveCallConfig = async () => { throw new Error('invalid setup') }
    await assert.rejects(adapter.createSession({ workspaceId: 'w' }, { title: 'test', model: 'same', provider: 'a' }))
    assert.deepEqual(calls, ['models/catalog'])
  }
})

test('blank session exposes its inherited selection and rejects a stale cross-call snapshot', async () => {
  const { adapter, current, calls } = fixture()
  const [row] = await adapter.sessions()
  assert.equal(row.modelSource, 'inherited')
  assert.equal(row.model, 'same')
  assert.equal(row.provider, 'a')
  assert.ok(row.modelRevision)
  current.provider = 'b'
  await assert.rejects(runTool('dsh', 'peer_set_model', { session: 's', workspace: 'w', reasoningEffort: 'high',
    expectedModelRevision: row.modelRevision }, { adapter }), /变化/)
  assert.ok(!calls.includes('select'))
})

test('two queued edits to the same snapshot cannot both overwrite the selection', async () => {
  const { adapter, services, calls } = fixture()
  let tail = Promise.resolve()
  services.sessionController.agents.serializeImageAdmission = (_, run) => (tail = tail.then(run))
  const [row] = await adapter.sessions()
  const edits = await Promise.allSettled([
    adapter.setModel(row, { reasoningEffort: 'high' }),
    adapter.setModel(row, { provider: 'b', model: 'same' }),
  ])
  assert.equal(edits[0].status, 'fulfilled')
  assert.equal(edits[1].reason.code, 'MODEL_CHANGED')
  assert.equal(calls.filter(m => m === 'select').length, 1)
})

test('post-creation configuration failure returns the created ID and never creates a second session', async () => {
  const { adapter, services, calls } = fixture()
  let checks = 0
  services.llm.isModelInCatalog = async () => ++checks === 1
  await assert.rejects(adapter.createSession({ workspaceId: 'w' }, { provider: 'a', model: 'same' }), error => {
    assert.equal(error.code, 'SESSION_SETUP_FAILED')
    assert.equal(error.details.session.sessionId, 's')
    assert.equal(error.details.created, true)
    return true
  })
  assert.equal(calls.filter(m => m === 'session/create').length, 1)
  assert.ok(!calls.includes('select'))
})

test('unavailable defaults do not break ordinary session creation or listing', async () => {
  const { adapter, services } = fixture()
  services.agentDefaultModel.currentSelection = () => { throw new Error('defaults not ready') }
  const session = await adapter.createSession({ workspaceId: 'w' }, {})
  assert.equal(session.modelSource, 'unknown')
  const [row] = await adapter.sessions()
  assert.equal(row.modelSource, 'unknown')
  await assert.rejects(adapter.setModel(row, { reasoningEffort: 'low' }), /无法确认会话当前模型/)
})

test('both hosts reuse a valid model choice and prompt only when needed', async () => {
  const { codexTools } = await import('../src/tools.js')
  const { dispatchMcp } = await import('../src/mcp-protocol.js')
  const { tools } = await dispatchMcp('tools/list')
  for (const [definitions, prompt] of [[codexTools, 'ask_user_question'], [tools, 'request_user_input']]) {
    for (const name of ['peer_create_session', 'peer_set_model', 'peer_send', 'peer_ask']) {
      const description = definitions.find(tool => tool.name === name).description
      assert.ok(description.includes(prompt))
      assert.match(description, /Reuse a still-available choice.*without asking again/)
      assert.match(description, /inherited default alone is not a user choice/)
      assert.match(description, /peer_models.*wait.*ask in chat.*Stop on cancellation/)
    }
    assert.ok(!definitions.find(tool => tool.name === 'peer_sessions').description.includes(prompt))
  }
})
