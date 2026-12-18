import { createHash } from 'node:crypto'
import { requireText } from './state.js'

export function dshModels(catalog) {
  const providers = new Set(catalog.routableProviders)
  return catalog.groups.filter(group => providers.has(group.id)).flatMap(group =>
    group.models.map(item => ({
      provider: group.id, providerName: group.name, model: item.id, displayName: item.name,
      isDefault: catalog.default?.provider === group.id && catalog.default.model === item.id,
      defaultReasoningEffort: item.reasoning?.defaultEffort,
      supportedReasoningEfforts: item.reasoning?.efforts?.map(option => option.id) ?? [],
    })))
}

function revision(value) {
  return createHash('sha256').update(JSON.stringify([value?.provider, value?.model, value?.reasoningEffort])).digest('hex')
}

export function sessionSelection(next, fallback) {
  const value = next ?? fallback
  if (!value?.model || !value.provider) return { modelSource: 'unknown' }
  return {
    provider: value.provider, model: value.model, reasoningEffort: value.reasoningEffort,
    modelSource: next ? 'recorded' : 'inherited', modelRevision: revision(value),
  }
}

export function defaultSelection(ctx) {
  // Optional metadata must not turn an already created session into a failed call.
  try { return ctx?.get?.('agentDefaultModel')?.currentSelection?.() }
  catch { return undefined }
}

function changed() {
  throw Object.assign(new Error('会话模型或推理强度已变化，请重新查询 peer_sessions'), { code: 'MODEL_CHANGED' })
}

export function chooseDshModel(models, args, current) {
  if (args.provider !== undefined && args.model === undefined) throw new Error('指定 provider 时请同时指定 model')
  const model = args.model === undefined ? current?.model : requireText(args.model, 'model')
  const provider = args.model === undefined ? current?.provider :
    args.provider === undefined ? undefined : requireText(args.provider, 'provider')
  const matches = models.filter(item => model === undefined ? item.isDefault :
    item.model === model && (provider === undefined || item.provider === provider))
  if (matches.length > 1) throw new Error('多个服务商提供同名模型，请通过 peer_models 查询并指定 provider 和 model')
  if (!matches.length) throw new Error('没有匹配的 DSH 模型，请通过 peer_models 查询并指定 provider 和 model')
  const selected = matches[0]
  const effort = args.reasoningEffort === undefined ? selected.defaultReasoningEffort : requireText(args.reasoningEffort, 'reasoningEffort')
  if (effort !== undefined && !selected.supportedReasoningEfforts.includes(effort)) {
    throw new Error(`${selected.model} 不支持该推理强度，可选值：${selected.supportedReasoningEfforts.join(', ') || '无'}`)
  }
  return { provider: selected.provider, model: selected.model, ...(effort !== undefined && { reasoningEffort: effort }) }
}

function modelServices(ctx) {
  const controller = ctx?.get?.('sessionController')
  const registry = ctx?.get?.('workspaceRegistry')
  const llm = ctx?.get?.('llm')
  const agents = ctx?.get?.('agents')
  if (typeof controller?.agents?.serializeImageAdmission !== 'function' || typeof controller?.resolveAgent !== 'function' ||
      typeof registry?.get !== 'function' || !Array.isArray(registry.archivedSessionIds) || typeof agents?.get !== 'function' ||
      typeof llm?.isModelInCatalog !== 'function' || typeof llm?.resolveCallConfig !== 'function') {
    throw new Error('当前 DSH 不支持独立会话模型设置，未修改全局默认值')
  }
  return { controller, registry, llm, agents }
}

async function validateSelection(llm, selected, signal) {
  signal?.throwIfAborted()
  if (!await llm.isModelInCatalog(selected.provider, selected.model)) throw new Error('DSH 模型已不可用')
  await llm.resolveCallConfig(selected)
  signal?.throwIfAborted()
}

export async function preflightDshModel(ctx, selected, signal) {
  await validateSelection(modelServices(ctx).llm, selected, signal)
}

// DSH 0.3 session/selectModel also saves a global default. Use the live
// session's selection event only, serialized with the host's image admission.
export async function setDshModel(ctx, target, args, models, signal) {
  if (target.modelSource === 'unknown' && args.model === undefined) {
    throw new Error('无法确认会话当前模型，请同时指定 provider 和 model')
  }
  const { controller, registry, llm, agents } = modelServices(ctx)
  const { sessionId, workspaceId } = target
  function checkTarget() {
    signal?.throwIfAborted()
    if (!registry.get(workspaceId)?.sessionIds.includes(sessionId) || registry.archivedSessionIds.includes(sessionId)) {
      throw new Error('DSH 会话已归档或不属于指定工程')
    }
  }
  checkTarget()
  const { agent } = await controller.resolveAgent(sessionId)
  if (!agent || agent.id !== sessionId) throw new Error('无法恢复指定 DSH 会话')
  return controller.agents.serializeImageAdmission(agent, async () => {
    checkTarget()
    const current = agent.model.current()
    const initial = revision(current)
    if (args.expectedModelRevision !== undefined && args.expectedModelRevision !== initial) changed()
    if (target.modelRevision && target.modelRevision !== initial) changed()
    if (!target.modelRevision && target.model && (target.model !== current?.model || target.provider !== current?.provider)) changed()
    if (!current?.model && args.model === undefined) throw new Error('会话未记录模型，请同时指定 model')
    const selected = chooseDshModel(models, args, current)
    await validateSelection(llm, selected, signal)
    checkTarget()
    if (agents.get(sessionId) !== agent || agent.status === 'running' || agent.inbox.nextTurn.length || agent.inbox.nextStep.length) {
      throw new Error('DSH 会话已切换、正在运行或有待处理消息')
    }
    if (revision(agent.model.current()) !== initial) changed()
    agent.model.select(selected)
    const saved = agent.model.current()
    if (Object.entries(selected).some(([key, value]) => saved?.[key] !== value)) throw new Error('未能确认 DSH 会话模型，请重新查询 peer_sessions')
    return { workspaceId, sessionId, ...sessionSelection(saved) }
  })
}
