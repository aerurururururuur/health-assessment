/* 健康测评 · 前端流程（服务端为唯一数据权威） */
(() => {
  'use strict'

  const STEPS = ['identity', 'body', 'activity']
  const STEP_TITLES = ['基本信息', '身体数据', '运动频率']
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
    busy: false,
  }

  const $ = (id) => document.getElementById(id)

  /** 站内链接必须保留当前 URL 的分享码等查询参数。 */
  function sessionUrl(sessionId) {
    const url = new URL(window.location.href)
    url.searchParams.set('session', sessionId)
    return `${url.pathname}${url.search}`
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

  function formatDetails(details) {
    if (!details || typeof details !== 'object') return ''
    return Object.entries(details)
      .map(([field, messages]) => `${field}: ${Array.isArray(messages) ? messages.join('、') : messages}`)
      .join('；')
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

  function renderStep() {
    const step = STEPS[state.stepIndex]
    $('stepCounter').textContent = `第 ${state.stepIndex + 1} / 3 步`
    $('stepTitle').textContent = STEP_TITLES[state.stepIndex]
    $('progressFill').style.width = `${((state.stepIndex + 1) / STEPS.length) * 100}%`
    for (const label of document.querySelectorAll('[data-step-label]')) {
      label.classList.toggle('current', label.getAttribute('data-step-label') === step)
    }
    for (const panel of document.querySelectorAll('.step-panel')) {
      panel.hidden = panel.getAttribute('data-panel') !== step
    }
    $('backBtn').hidden = state.stepIndex === 0
    $('nextLabel').textContent = state.stepIndex === STEPS.length - 1 ? '生成评估报告' : '下一步'

    const profile = state.profile || {}
    if (step === 'identity') {
      for (const radio of document.querySelectorAll('input[name="gender"], input[name="goal"]')) {
        radio.checked = profile[radio.name] === radio.value
      }
    } else if (step === 'body') {
      for (const field of ['age', 'heightCm', 'weightKg', 'targetWeightKg']) {
        $(`field-${field}`).value = profile[field] === null || profile[field] === undefined ? '' : String(profile[field])
      }
    } else {
      for (const radio of document.querySelectorAll('input[name="activityFrequency"]')) {
        radio.checked = profile.activityFrequency === radio.value
      }
    }
    clearError()
  }

  function collectStepData(step) {
    if (step === 'identity' || step === 'activity') {
      const name = step === 'identity' ? 'gender' : 'activityFrequency'
      const checked = document.querySelector(`input[name="${name}"]:checked`)
      const data = {}
      if (checked) data[name] = checked.value
      if (step === 'identity') {
        const goal = document.querySelector('input[name="goal"]:checked')
        if (goal) data.goal = goal.value
      }
      return data
    }
    const data = {}
    for (const field of ['age', 'heightCm', 'weightKg', 'targetWeightKg']) {
      const raw = $(`field-${field}`).value.trim()
      data[field] = raw === '' ? null : Number(raw)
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
    const firstMissing = STEPS.findIndex((step) => progress.missingSteps.includes(step))
    state.stepIndex = firstMissing === -1 ? STEPS.length - 1 : firstMissing
    renderStep()
    showView('form')
  }

  async function showResultPage() {
    showView('loading')
    if (state.sessionId === null) {
      throw new Error('缺少测评会话')
    }
    await request(`/api/assessment/sessions/${state.sessionId}/assessment`, { method: 'POST' })
    const result = await request(`/api/assessment/sessions/${state.sessionId}/result`)
    renderResult(result)
    showView('result')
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
    const x = (i) => pad.left + (i / Math.max(1, points.length - 1)) * (width - pad.left - pad.right)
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
    $('metricBmi').textContent = Number(result.bmi).toFixed(1)
    $('metricCategory').textContent = CATEGORY_LABELS[result.bmiCategory] || result.bmiCategory
    $('metricCalories').textContent = Number(result.dailyCalories).toLocaleString('zh-CN')
    $('accessBadge').textContent = isFull ? '完整报告 · 已解锁' : '基础报告'
    $('accessBadge').classList.toggle('is-full', isFull)
    $('resultSubtitle').textContent = isFull
      ? '完整预测曲线已解锁。'
      : '以下为基础评估，完整目标预测曲线需解锁后查看。'
    $('upsellMessage').textContent = result.upsellMessage || '解锁完整目标预测曲线'

    const chartStage = $('chartStage')
    chartStage.innerHTML = isFull ? buildChartSvg(result.projection) : ''
    chartStage.classList.toggle('is-locked', !isFull)
    $('lockedOverlay').hidden = isFull
    $('upsellBanner').hidden = isFull
    $('chartLegend').textContent = isFull ? `${result.projection.length} 周推演` : '会员可见'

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
      if (state.busy || state.sessionId === null) return
      const step = STEPS[state.stepIndex]
      const data = collectStepData(step)
      const required = step === 'identity' ? ['gender', 'goal'] : step === 'activity' ? ['activityFrequency'] : ['age', 'heightCm', 'weightKg', 'targetWeightKg']
      const missing = required.filter((field) => data[field] === null || data[field] === undefined || data[field] === '')
      if (missing.length > 0) {
        showError('请先完整填写本步内容，再继续下一步。')
        return
      }
      state.busy = true
      const nextBtn = $('nextBtn')
      nextBtn.disabled = true
      try {
        await saveStep(step, data)
        if (state.stepIndex === STEPS.length - 1) {
          await showResultPage()
        } else {
          state.stepIndex += 1
          renderStep()
        }
      } catch (error) {
        showError(formatDetails(error.details) || error.message || '保存失败，请重试')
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
