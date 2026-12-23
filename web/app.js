/* 健康测评 · 配置驱动前端（服务端为唯一数据权威） */
;(() => {
  'use strict'

  const CATEGORY_LABELS = {
    underweight: '偏轻 · 关注营养',
    normal: '健康区间',
    overweight: '超重 · 温和调整',
    obese: '肥胖 · 循序渐进',
  }
  const PRICE_CENTS = 9900
  const STORAGE_KEY = 'health_assessment_session_id'

  const state = {
    sessionId: null,
    version: 0,
    stepIndex: 0,
    profile: null,
    flow: null,
    busy: false,
  }

  const $ = (id) => document.getElementById(id)

  /** 站内链接必须保留当前 URL 的分享码等查询参数。 */
  function sessionUrl(sessionId) {
    const url = new URL(window.location.href)
    url.searchParams.set('session', sessionId)
    return `${url.pathname}${url.search}`
  }

  function escapeHtml(value) {
    return String(value).replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    )
  }

  function showView(name) {
    for (const view of document.querySelectorAll('.view')) {
      view.classList.toggle('is-active', view.id === `view-${name}`)
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function showError(message) {
    $('formError').textContent = message
    $('formError').hidden = false
  }

  function clearError() {
    $('formError').hidden = true
    $('formError').textContent = ''
  }

  function toast(message) {
    const el = $('toast')
    el.textContent = message
    el.hidden = false
    window.clearTimeout(toast._timer)
    toast._timer = window.setTimeout(() => {
      el.hidden = true
    }, 3200)
  }

  /** 字段 id → 中文标签：报错不再直接暴露内部字段名。 */
  function fieldLabel(id) {
    for (const step of state.flow?.steps || []) {
      const field = step.fields.find((item) => item.id === id)
      if (field) return field.label
    }
    return id
  }

  function formatDetails(details) {
    if (!details || typeof details !== 'object') return ''
    return Object.entries(details)
      .map(
        ([field, messages]) =>
          `${fieldLabel(field)}：${Array.isArray(messages) ? messages.join('、') : messages}`,
      )
      .join('；')
  }

  /** 服务端按字段报错；定位到该字段所在步骤，避免错误落在无法修改的当步。 */
  function locateDetailsStep(details) {
    const keys = Object.keys(details || {})
    return (state.flow?.steps || []).findIndex((step) =>
      step.fields.some((field) => keys.includes(field.id)),
    )
  }

  /** 统一的字段级错误展示：退回表单、跳到出错字段所在步骤、显示中文原因。 */
  function showFieldError(error) {
    const details = error.details || {}
    const badStep = locateDetailsStep(details)
    if (badStep >= 0) state.stepIndex = badStep
    showView('form')
    renderStep()
    const text = formatDetails(details) || error.message || '保存失败，请重试'
    const step = state.flow.steps[state.stepIndex]
    showError(`${badStep >= 0 && step ? `已定位到「${step.title}」：` : ''}${text}`)
  }

  async function request(endpoint, options = {}) {
    const response = await fetch(endpoint, {
      method: options.method || 'GET',
      headers: options.body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
    let payload
    try {
      payload = await response.json()
    } catch {
      throw new Error(`服务响应异常 (HTTP ${response.status})`)
    }
    if (!response.ok || payload.code !== 0) {
      const err = new Error(payload.message || `请求失败 (HTTP ${response.status})`)
      err.code = payload.code
      err.details = payload.details
      throw err
    }
    return payload.result
  }

  function rememberSession(sessionId) {
    state.sessionId = sessionId
    try {
      localStorage.setItem(STORAGE_KEY, sessionId)
    } catch {
      // 隐私模式下忽略本地存储失败
    }
    window.history.replaceState({}, '', sessionUrl(sessionId))
    $('sessionTag').textContent = `会话 ${sessionId}`
  }

  function getStoredSession() {
    try {
      return localStorage.getItem(STORAGE_KEY)
    } catch {
      return null
    }
  }

  /** 由字段定义生成控件；加字段、加步骤都无需改前端代码。 */
  function choiceFieldHtml(field) {
    const options = field.options || []
    const stacked = options.length > 3
    const layout = stacked
      ? 'choice-stack'
      : options.length <= 2
        ? 'choice-grid two'
        : 'choice-grid three'
    const inputType = field.kind === 'multi' ? 'checkbox' : 'radio'
    const choices = options
      .map(
        (option) => `
      <label class="choice ${stacked ? 'row-choice' : ''}">
        <input type="${inputType}" name="${escapeHtml(field.id)}" value="${escapeHtml(option.value)}" />
        <span class="choice-body"><strong>${escapeHtml(option.label)}</strong>${option.hint ? `<small>${escapeHtml(option.hint)}</small>` : ''}</span>
      </label>`,
      )
      .join('')
    return `
      <div class="field-group">
        <label class="field-label">${escapeHtml(field.label)}${field.required ? ' <em>*</em>' : ' <small>（选填）</small>'}</label>
        <div class="${layout}">${choices}</div>
        ${field.hint ? `<div class="field-hint">${escapeHtml(field.hint)}</div>` : ''}
      </div>`
  }

  function numberFieldHtml(field) {
    if (field.kind === 'date') {
      return `
        <label class="num-field"><span>${escapeHtml(field.label)} <em>选填</em></span>
          <div class="input-unit"><input id="field-${escapeHtml(field.id)}" name="${escapeHtml(field.id)}" type="date" /><em>日期</em></div>
        </label>`
    }
    const range =
      field.min !== undefined && field.max !== undefined
        ? `${field.min}–${field.max} ${field.unit || ''}`
        : ''
    return `
      <label class="num-field"><span>${escapeHtml(field.label)} <em>${escapeHtml(range)}</em></span>
        <div class="input-unit"><input id="field-${escapeHtml(field.id)}" name="${escapeHtml(field.id)}" type="number" inputmode="decimal"
          ${field.min !== undefined ? `min="${field.min}"` : ''} ${field.max !== undefined ? `max="${field.max}"` : ''}
          step="${field.step || 1}" placeholder="" /><em>${escapeHtml(field.unit || '')}</em></div>
      </label>`
  }

  function stepHtml(step) {
    const choices = step.fields
      .filter((f) => ['enum', 'boolean', 'multi'].includes(f.kind))
      .map(choiceFieldHtml)
      .join('')
    const numbers = step.fields.filter((f) => ['number', 'date'].includes(f.kind))
    const numberBlock =
      numbers.length > 0
        ? `<div class="number-grid">${numbers.map(numberFieldHtml).join('')}</div>`
        : ''
    const hint =
      step.tier === 'enhanced'
        ? '<div class="hint-box">补充维度会收窄置信带；跳过仍可评估，但结果不确定性更高。</div>'
        : ''
    const consistency = step.fields.some((field) => field.id === 'targetWeightKg')
      ? '<div class="consistency-hint" id="consistencyHint"></div>'
      : ''
    return `<h2>${escapeHtml(step.title)}</h2><p class="step-desc">${escapeHtml(step.description)}</p>${choices}${numberBlock}${consistency}${hint}`
  }

  function fillStep(step) {
    const profile = state.profile || {}
    for (const field of step.fields) {
      const value = profile[field.id]
      if (value === null || value === undefined) continue
      if (field.kind === 'multi') {
        const selected = Array.isArray(value) ? value : []
        for (const input of document.querySelectorAll(`input[name="${field.id}"]`)) {
          input.checked = selected.includes(input.value)
        }
      } else if (field.kind === 'date') {
        const input = $(`field-${field.id}`)
        if (input) input.value = new Date(value).toISOString().slice(0, 10)
      } else if (field.kind === 'number') {
        const input = $(`field-${field.id}`)
        if (input) input.value = String(value)
      } else {
        const target = document.querySelector(
          `input[name="${field.id}"][value="${field.kind === 'boolean' ? String(value) : value}"]`,
        )
        if (target) target.checked = true
      }
    }
  }

  /** 目标方向与目标体重的一致性规则由 /flow 下发，前后端共用同一份定义。 */
  function activeConsistencyRule(goal) {
    return (state.flow.consistency || []).find((rule) => rule.goal === goal) || null
  }

  function directionOk(rule, weight, target) {
    const delta = target - weight
    return rule.direction === 'below'
      ? delta <= -rule.minGapKg
      : rule.direction === 'above'
        ? delta >= rule.minGapKg
        : Math.abs(delta) <= rule.toleranceKg
  }

  function suggestedRange(rule, weight) {
    if (rule.direction === 'below') return `≤ ${Number((weight - rule.minGapKg).toFixed(1))} kg`
    if (rule.direction === 'above') return `≥ ${Number((weight + rule.minGapKg).toFixed(1))} kg`
    return `${Number((weight - rule.toleranceKg).toFixed(1))}–${Number((weight + rule.toleranceKg).toFixed(1))} kg`
  }

  function readCurrentWeight() {
    const input = $('field-weightKg')
    if (input && input.value.trim() !== '') return Number(input.value)
    return state.profile?.weightKg ?? null
  }

  /** 在「身体数据」步实时联动目标方向，给出建议范围与输入约束。 */
  function applyGoalConstraints() {
    const hint = $('consistencyHint')
    const target = $('field-targetWeightKg')
    if (!hint || !target) return
    target.removeAttribute('min')
    target.removeAttribute('max')
    const rule = activeConsistencyRule(state.profile?.goal)
    const weight = readCurrentWeight()
    const field = state.flow.steps
      .flatMap((step) => step.fields)
      .find((item) => item.id === 'targetWeightKg')
    if (field?.min !== undefined) target.setAttribute('min', String(field.min))
    if (field?.max !== undefined) target.setAttribute('max', String(field.max))
    if (!rule) {
      hint.textContent = '请先在第 1 步选择目标方向，再填写目标体重。'
      return
    }
    if (weight === null || !Number.isFinite(weight)) {
      hint.textContent = `目标方向「${rule.label}」：${rule.hint}；填写当前体重后会给出建议范围。方向在第 1 步，数值只在这里填一次。`
      return
    }
    if (rule.direction === 'below') {
      target.setAttribute('max', String(Number((weight - rule.minGapKg).toFixed(1))))
    } else if (rule.direction === 'above') {
      target.setAttribute('min', String(Number((weight + rule.minGapKg).toFixed(1))))
    } else {
      target.setAttribute('min', String(Number((weight - rule.toleranceKg).toFixed(1))))
      target.setAttribute('max', String(Number((weight + rule.toleranceKg).toFixed(1))))
    }
    const range = suggestedRange(rule, weight)
    const entered = target.value.trim() === '' ? null : Number(target.value)
    const conflict =
      entered !== null && Number.isFinite(entered) && !directionOk(rule, weight, entered)
    hint.classList.toggle('is-conflict', conflict)
    hint.textContent = conflict
      ? `已填目标体重 ${entered} kg 与目标方向「${rule.label}」不一致，请在本页改为 ${range}（当前体重 ${weight} kg），或返回第 1 步调整目标方向。`
      : `目标方向「${rule.label}」：目标体重建议 ${range}（当前体重 ${weight} kg）。方向在第 1 步，数值只在这里填一次。`
  }

  /**
   * 提交前预检只在本步能修改目标体重时执行。
   * 第 1 步改目标方向绝不拦：否则用户被要求去第 2 步修，却被挡在第 1 步进不去。
   */
  function localConsistencyMessage(step, data) {
    if (!step.fields.some((field) => field.id === 'targetWeightKg')) return null
    const merged = { ...(state.profile || {}), ...data }
    const rule = activeConsistencyRule(merged.goal)
    if (!rule || merged.weightKg == null || merged.targetWeightKg == null) return null
    const delta = merged.targetWeightKg - merged.weightKg
    if (Math.abs(delta) > merged.weightKg * 0.5) {
      return `目标体重：与当前体重差距过大（相差 ${Math.abs(delta).toFixed(1)} kg，上限 ${(merged.weightKg * 0.5).toFixed(1)} kg）`
    }
    if (directionOk(rule, merged.weightKg, merged.targetWeightKg)) return null
    return `请在本页修改目标体重为 ${suggestedRange(rule, merged.weightKg)}，或返回第 1 步调整目标方向。目标体重 ${merged.targetWeightKg} kg 与目标方向「${rule.label}」不一致（当前体重 ${merged.weightKg} kg）。${rule.hint}`
  }

  function renderStep() {
    const steps = state.flow.steps
    const step = steps[state.stepIndex]
    $('stepCounter').textContent = `第 ${state.stepIndex + 1} / ${steps.length} 步`
    $('stepTitle').textContent = step.title
    $('progressFill').style.width = `${((state.stepIndex + 1) / steps.length) * 100}%`
    $('progressLabels').innerHTML = steps
      .map(
        (s) =>
          `<span data-step-label="${escapeHtml(s.id)}" class="${s.id === step.id ? 'current' : ''}">${escapeHtml(s.title)}</span>`,
      )
      .join('')
    $('stepPanel').innerHTML = stepHtml(step)
    $('backBtn').hidden = state.stepIndex === 0
    $('nextLabel').textContent = state.stepIndex === steps.length - 1 ? '生成评估报告' : '下一步'
    fillStep(step)
    applyGoalConstraints()
    const weightInput = $('field-weightKg')
    if (weightInput) weightInput.addEventListener('input', applyGoalConstraints)
    const targetInput = $('field-targetWeightKg')
    if (targetInput) targetInput.addEventListener('input', applyGoalConstraints)
    clearError()
  }

  function collectStepData(step) {
    const data = {}
    for (const field of step.fields) {
      if (field.kind === 'multi') {
        const selected = Array.from(
          document.querySelectorAll(`input[name="${field.id}"]:checked`),
        ).map((input) => input.value)
        if (selected.length > 0 || field.required) data[field.id] = selected
      } else if (['enum', 'boolean'].includes(field.kind)) {
        const checked = document.querySelector(`input[name="${field.id}"]:checked`)
        if (checked)
          data[field.id] = field.kind === 'boolean' ? checked.value === 'true' : checked.value
      } else {
        const input = $(`field-${field.id}`)
        if (!input) continue
        const raw = input.value.trim()
        if (raw === '') continue
        data[field.id] = field.kind === 'date' ? new Date(`${raw}T00:00:00`).getTime() : Number(raw)
      }
    }
    return data
  }

  async function saveStep(step, data) {
    const payload = { step, data }
    if (state.version > 0) payload.expectedVersion = state.version
    try {
      const result = await request(`/api/assessment/sessions/${state.sessionId}/steps`, {
        method: 'POST',
        body: payload,
      })
      state.version = result.session.version
      state.profile = result.profile
      return true
    } catch (error) {
      if (error.code !== 40903) throw error
      // 乐观锁冲突：刷新最新进度后重试一次，避免静默覆盖
      const progress = await request(`/api/assessment/sessions/${state.sessionId}/progress`)
      state.version = progress.session.version
      state.profile = progress.profile
      const retry = await request(`/api/assessment/sessions/${state.sessionId}/steps`, {
        method: 'POST',
        body: { step, data, expectedVersion: state.version },
      })
      state.version = retry.session.version
      state.profile = retry.profile
      return true
    }
  }

  async function createNewSession() {
    const session = await request('/api/assessment/sessions', { method: 'POST' })
    rememberSession(session.id)
    state.version = session.version
    state.profile = null
    state.stepIndex = 0
    renderStep()
    showView('form')
  }

  async function loadSession(sessionId) {
    const progress = await request(`/api/assessment/sessions/${sessionId}/progress`)
    rememberSession(sessionId)
    state.version = progress.session.version
    state.profile = progress.profile

    if (progress.session.status === 'computed') {
      await showResultPage()
      return
    }
    const missing = [...progress.missingSteps, ...progress.missingEnhancedSteps]
    const firstMissing = state.flow.steps.findIndex((step) => missing.includes(step.id))
    state.stepIndex = firstMissing === -1 ? state.flow.steps.length - 1 : firstMissing
    renderStep()
    showView('form')
  }

  async function showResultPage() {
    showView('loading')
    if (state.sessionId === null) {
      showView('landing')
      throw new Error('缺少测评会话')
    }
    try {
      await request(`/api/assessment/sessions/${state.sessionId}/assessment`, { method: 'POST' })
      const result = await request(`/api/assessment/sessions/${state.sessionId}/result`)
      renderResult(result)
      showView('result')
    } catch (error) {
      // 生成失败必须退回表单并显示服务端原因，不能永久卡在加载态
      showFieldError(error)
    }
  }

  function formatDate(timestamp) {
    const date = new Date(timestamp)
    const pad = (n) => String(n).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  }

  function buildChartSvg(points) {
    const width = 780
    const height = 230
    const pad = { top: 22, right: 54, bottom: 30, left: 46 }
    const weights = points.map((p) => p.weightKg)
    const minW = Math.floor(Math.min(...weights) - 1)
    const maxW = Math.ceil(Math.max(...weights) + 1)
    const span = Math.max(1, maxW - minW)
    const x = (i) =>
      pad.left + (i / Math.max(1, points.length - 1)) * (width - pad.left - pad.right)
    const y = (w) => pad.top + ((maxW - w) / span) * (height - pad.top - pad.bottom)
    const coords = points.map((p, i) => `${x(i).toFixed(1)},${y(p.weightKg).toFixed(1)}`)
    const line = coords.join(' ')
    const area = `${pad.left},${height - pad.bottom} ${line} ${x(points.length - 1).toFixed(1)},${height - pad.bottom}`

    const gridLines = [0, 0.5, 1]
      .map((ratio) => {
        const yy = pad.top + ratio * (height - pad.top - pad.bottom)
        return `<line x1="${pad.left}" y1="${yy}" x2="${width - pad.right}" y2="${yy}" stroke="rgba(20,42,36,.08)" stroke-dasharray="4 5"/><text x="${pad.left - 9}" y="${yy + 4}" text-anchor="end" font-size="11" fill="#81958d">${(maxW - ratio * span).toFixed(1)}</text>`
      })
      .join('')

    const first = points[0]
    const last = points[points.length - 1]
    const endLabels = `<circle cx="${x(0)}" cy="${y(first.weightKg)}" r="5" fill="#fff" stroke="#0f3d33" stroke-width="2.5"/><text x="${x(0)}" y="${y(first.weightKg) - 12}" font-size="12" font-weight="700" fill="#0f3d33">${first.weightKg} kg</text><circle cx="${x(points.length - 1)}" cy="${y(last.weightKg)}" r="6" fill="#e77857" stroke="#fff" stroke-width="2.5"/><text x="${x(points.length - 1)}" y="${y(last.weightKg) - 13}" text-anchor="end" font-size="12" font-weight="700" fill="#b34d30">${last.weightKg} kg</text>`

    return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="目标体重预测曲线">
      <defs><linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2d7a62" stop-opacity=".24"/><stop offset="100%" stop-color="#2d7a62" stop-opacity="0"/></linearGradient></defs>
      ${gridLines}
      <polygon points="${area}" fill="url(#chartFill)"/>
      <polyline points="${line}" fill="none" stroke="#0f3d33" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      ${endLabels}
      <text x="${pad.left}" y="${height - 7}" font-size="11" fill="#81958d">第 1 周</text>
      <text x="${width - pad.right}" y="${height - 7}" text-anchor="end" font-size="11" fill="#81958d">第 ${last.week} 周</text>
    </svg>`
  }

  function renderResult(result) {
    const isFull = result.access === 'full'
    const completeness =
      result.dataCompleteness || (result.explain && result.explain.dataCompleteness)
    $('metricBmi').textContent = Number(result.bmi).toFixed(1)
    $('metricCategory').textContent = CATEGORY_LABELS[result.bmiCategory] || result.bmiCategory
    $('metricCalories').textContent = Number(result.dailyCalories).toLocaleString('zh-CN')
    $('accessBadge').textContent = isFull ? '完整报告 · 已解锁' : '基础报告'
    $('accessBadge').classList.toggle('is-full', isFull)
    $('resultSubtitle').textContent = isFull
      ? '完整预测曲线已解锁。'
      : '以下为基础评估，完整目标预测曲线需解锁后查看。'
    $('completenessNote').textContent = completeness
      ? `数据完整度 ${completeness.collectedFields}/${completeness.totalFields} 字段 · ${completeness.answeredSteps}/${completeness.totalSteps} 步 · ${completeness.evidenceCount}/${completeness.maxEvidenceCount} 条证据 · 不确定度下降 ${(completeness.uncertaintyReduction * 100).toFixed(1)}%`
      : ''
    $('upsellMessage').textContent = result.upsellMessage || '解锁完整目标预测曲线'

    const chartStage = $('chartStage')
    chartStage.innerHTML = isFull ? buildChartSvg(result.projection) : ''
    chartStage.classList.toggle('is-locked', !isFull)
    $('lockedOverlay').hidden = isFull
    $('upsellBanner').hidden = isFull
    $('chartLegend').textContent = isFull
      ? `${result.projection.length} 周推演 · ${completeness ? completeness.evidenceCount + ' 条证据' : ''}`
      : '会员可见'

    $('metricTargetCard').classList.toggle('is-unlocked', isFull)
    $('metricTargetDate').textContent = isFull ? formatDate(result.targetDate) : '••••'
    $('metricRate').textContent = isFull
      ? `建议安全速率 ${Number(result.weeklyRateKg).toFixed(2)} kg / 周`
      : '解锁后查看'
  }

  function openPayModal() {
    if (state.sessionId !== null) $('payModal').hidden = false
  }

  function closePayModal() {
    $('payModal').hidden = true
  }

  async function confirmPay() {
    if (state.busy || state.sessionId === null) return
    state.busy = true
    const btn = $('confirmPayBtn')
    btn.disabled = true
    btn.textContent = '正在确认支付…'
    try {
      await request('/pay', {
        method: 'POST',
        body: {
          eventId: `evt-${window.crypto.randomUUID()}`,
          sessionId: state.sessionId,
          amountCents: PRICE_CENTS,
          currency: 'CNY',
          status: 'succeeded',
        },
      })
      const result = await request(`/api/assessment/sessions/${state.sessionId}/result`)
      renderResult(result)
      closePayModal()
      toast('订阅已激活，完整报告已解锁')
    } catch (error) {
      toast(error.message || '支付确认失败')
    } finally {
      state.busy = false
      btn.disabled = false
      btn.textContent = '确认支付 ¥99'
    }
  }

  function bindEvents() {
    $('startBtn').addEventListener('click', async () => {
      try {
        await createNewSession()
      } catch (error) {
        toast(error.message)
      }
    })
    $('resumeBtn').addEventListener('click', async () => {
      const id = getStoredSession()
      if (id === null) return
      try {
        await loadSession(id)
      } catch (error) {
        toast(error.message)
      }
    })
    $('brandLink').addEventListener('click', () => showView('landing'))
    $('backBtn').addEventListener('click', () => {
      if (state.stepIndex > 0) {
        state.stepIndex -= 1
        renderStep()
      }
    })
    $('assessmentForm').addEventListener('submit', async (event) => {
      event.preventDefault()
      if (state.busy || state.sessionId === null || state.flow === null) return
      const step = state.flow.steps[state.stepIndex]
      const data = collectStepData(step)
      const missing = step.fields.filter((field) => {
        if (!field.required) return false
        const value = data[field.id]
        return value === undefined || value === null || value === '' || Number.isNaN(value)
      })
      if (missing.length > 0) {
        showError(`请先完整填写本步内容：${missing.map((f) => f.label).join('、')}`)
        return
      }
      const localIssue = localConsistencyMessage(step, data)
      if (localIssue) {
        showError(localIssue)
        return
      }
      state.busy = true
      const nextBtn = $('nextBtn')
      nextBtn.disabled = true
      try {
        await saveStep(step.id, data)
        if (state.stepIndex === state.flow.steps.length - 1) {
          await showResultPage()
        } else {
          state.stepIndex += 1
          renderStep()
        }
      } catch (error) {
        // 跨步冲突时错误字段可能在别的步骤，必须跳过去才能修改
        showFieldError(error)
      } finally {
        state.busy = false
        nextBtn.disabled = false
      }
    })
    $('unlockBtn').addEventListener('click', openPayModal)
    $('overlayUnlockBtn').addEventListener('click', openPayModal)
    $('modalCloseBtn').addEventListener('click', closePayModal)
    $('payModal').addEventListener('click', (event) => {
      if (event.target === $('payModal')) closePayModal()
    })
    $('confirmPayBtn').addEventListener('click', confirmPay)
    $('restartBtn').addEventListener('click', async () => {
      try {
        await createNewSession()
      } catch (error) {
        toast(error.message)
      }
    })
  }

  async function bootstrap() {
    bindEvents()
    $('demoFreeLink').href = sessionUrl('demo-free-session')
    $('demoPaidLink').href = sessionUrl('demo-paid-session')

    try {
      state.flow = await request('/api/assessment/flow')
    } catch (error) {
      toast(error.message || '流程配置加载失败')
      return
    }

    const urlSession = new URLSearchParams(window.location.search).get('session')
    const storedSession = getStoredSession()
    if (storedSession !== null) $('resumeBtn').hidden = false
    const target = urlSession || storedSession
    if (target === null) {
      showView('landing')
      return
    }
    try {
      await loadSession(target)
    } catch {
      $('resumeBtn').hidden = true
      showView('landing')
    }
  }

  void bootstrap()
})()
