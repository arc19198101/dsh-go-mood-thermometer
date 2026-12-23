// 心情温度计：安静的自我观察者。
// 记下每天的心情（0–100 的温度），状态条看连续打卡，面板里看七天曲线与分布。
// 数据存在插件目录 data/moods.json：
// { v:1, days:{...}, notes:{...}, water:{ "2026-12-10": 3 } }
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-go-mood-thermometer'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DATA_DIR = path.join(ROOT, 'data')
const INDEX = path.join(DATA_DIR, 'moods.json')
// 自己的 token 账本（自包含，不依赖用量插件）：按天记录 input/cache/output/calls。
const TOKEN_INDEX = path.join(DATA_DIR, 'tokens.json')
// 记账账本：多笔流水，{ v:1, entries:[{ id, day, type, amount, note, ts }] }
const BOOK_INDEX = path.join(DATA_DIR, 'book.json')

const PERIODS = [
  { id: 'today', zh: '今日', en: 'Today' },
  { id: 'week', zh: '本周', en: 'This week' },
  { id: 'month', zh: '本月', en: 'This month' },
  { id: 'all', zh: '全部', en: 'All time' },
]
let tokenPeriod = 'today'

// 五档心情：分数即“温度”，也是曲线的纵坐标。
const MOODS = [
  { score: 20, label: '很糟', en: 'Awful', emoji: '😣', tone: 'bad' },
  { score: 40, label: '低落', en: 'Low', emoji: '😕', tone: 'warn' },
  { score: 60, label: '平静', en: 'Calm', emoji: '😐', tone: 'info' },
  { score: 80, label: '不错', en: 'Good', emoji: '🙂', tone: 'good' },
  { score: 100, label: '超棒', en: 'Great', emoji: '😄', tone: 'good' },
]

// 温柔的话：随机显示一句，纯粹给心情面板收个尾。
const GENTLE_WORDS = [
  { zh: '慢慢来，你已经在路上了。', en: 'Take your time — you are already on your way.' },
  { zh: '今天辛苦了，记得对自己好一点。', en: 'You did enough today. Be kind to yourself.' },
  { zh: '不必和谁比，你有自己的节奏。', en: 'No need to compare — you have your own pace.' },
  { zh: '累的时候，停下来也是一种前进。', en: 'Resting is also a kind of progress.' },
  { zh: '你已经做得很好了，真的。', en: 'You are doing well. Really.' },
  { zh: '深呼吸，事情会一件件变好的。', en: 'Breathe. Things will get better, one by one.' },
  { zh: '允许自己有不太好的日子。', en: 'It is okay to have an off day.' },
  { zh: '每一次认真开始，都值得被温柔对待。', en: 'Every honest beginning deserves kindness.' },
  { zh: '别着急，花会按自己的时间开。', en: 'No rush — flowers bloom in their own time.' },
  { zh: '你不是落后，只是走在不同的路上。', en: 'You are not behind — just on a different path.' },
  { zh: '喝口水，看看窗外，歇一小会儿。', en: 'Have some water, look outside, rest a little.' },
  { zh: '今天的一个小步骤，也算数。', en: 'Even one small step today counts.' },
]
let gentleWord = GENTLE_WORDS[Math.floor(Math.random() * GENTLE_WORDS.length)]

let days = {}
let notes = {}
let water = {}
let loaded = false
let stripEmit = null
let stripScope = null
let stripCaps = null
let panelEmit = null
let panelLocale = 'zh-CN'
let typedNote = ''

const isEn = (locale) => String(locale || '').startsWith('en')

function load() {
  if (loaded) return
  loaded = true
  try {
    const raw = JSON.parse(fs.readFileSync(INDEX, 'utf8'))
    if (raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object') {
      days = raw.days
    }
    if (raw && typeof raw === 'object' && raw.notes && typeof raw.notes === 'object') {
      notes = raw.notes
    }
    if (raw && typeof raw === 'object' && raw.water && typeof raw.water === 'object') {
      water = raw.water
    }
  } catch {
    days = {}
    notes = {}
    water = {}
  }
}

function save() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    const tmp = INDEX + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, days, notes, water }))
    fs.renameSync(tmp, INDEX)
  } catch {
    // 写盘失败不影响当前会话内的查看
  }
}

function dayKey(date) {
  const d = date || new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function shiftDay(offset) {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() + offset)
  return d
}

function moodOf(score) {
  return MOODS.find((m) => m.score === score)
}

// 连续打卡：今天记了就从今天往前数；今天没记就从昨天往前数（今天还有机会补记）。
function streakOf() {
  let streak = 0
  let offset = days[dayKey()] !== undefined ? 0 : -1
  for (;;) {
    if (days[dayKey(shiftDay(offset))] === undefined) break
    streak++
    offset--
    if (streak > 3660) break
  }
  return streak
}

function last7() {
  const out = []
  for (let i = -6; i <= 0; i++) {
    const d = shiftDay(i)
    out.push({
      key: dayKey(d),
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      score: days[dayKey(d)],
    })
  }
  return out
}

function distribution(week) {
  return MOODS.map((m) => week.filter((d) => d.score === m.score).length)
}

function stripText(locale) {
  const zh = !isEn(locale)
  const today = days[dayKey()]
  const streak = streakOf()
  if (today === undefined) {
    return zh ? `连续 ${streak} 天 · 今天还没记` : `${streak}d streak · log today`
  }
  const m = moodOf(today)
  const face = m ? m.emoji : '🌡'
  const head = m ? (zh ? m.label : m.en) : (zh ? '已记' : 'logged')
  return zh
    ? `${face} ${head} ${today}° · 连续 ${streak} 天`
    : `${face} ${head} ${today}° · ${streak}d`
}

function repaintStrip() {
  if (typeof stripEmit !== 'function') return
  try {
    const tone = days[dayKey()] === undefined ? 'muted' : (moodOf(days[dayKey()])?.tone ?? 'muted')
    stripEmit({ text: stripText(stripCaps?.locale), icon: 'heart', tone })
  } catch {
    // 状态条可能已回收
  }
}

// 每个视图都可按 caps.locale 切中英文；数据走绑定，点按走 actions。
function moodView(scope, caps) {
  const zh = !isEn(caps?.locale)
  const week = last7()
  const children = [
    {
      type: 'actions',
      items: [
        { label: zh ? 'Token' : 'Token', action: 'go-token', icon: 'chart' },
        { label: zh ? '喝水' : 'Water', action: 'go-water', icon: 'heart' },
        { label: zh ? '记账' : 'Ledger', action: 'go-book', icon: 'wallet' },
      ],
    },
    {
      type: 'callout',
      text: { $: 'data.tip' },
      tone: 'info',
    },
    {
      type: 'text',
      text: { $: 'data.note' },
      tone: 'muted',
    },
    {
      type: 'options',
      id: 'rate',
      options: MOODS.map((m) => ({ label: `${m.emoji} ${zh ? m.label : m.en}`, value: m.score })),
      selected: { $: 'data.todayScore' },
    },
    {
      type: 'textField',
      label: zh ? '今天想说点什么' : 'A word for today',
      bind: 'data.noteText',
      placeholder: zh ? '给今天留一句话…' : 'Leave a line for today…',
      multiline: true,
      maxLines: 3,
      maxLength: 200,
      onChange: 'note-typed',
    },
    {
      type: 'actions',
      items: [
        { label: zh ? '保存备注' : 'Save note', action: 'save-note', icon: 'save' },
      ],
    },
    {
      type: 'row',
      children: [
        { type: 'metric', label: zh ? '连续打卡' : 'Streak', value: { $: 'data.streak' }, caption: zh ? '天' : 'days' },
        { type: 'metric', label: zh ? '今日温度' : 'Today', value: { $: 'data.temperature' }, tone: { $: 'data.todayTone' } },
      ],
    },
    {
      type: 'chart',
      kind: 'line',
      categories: week.map((d) => d.label),
      series: { $: 'data.trendSeries' },
      unit: '°',
      caption: zh ? '近七天 · 0° 表示当天未记录' : 'Last 7 days · 0° means no record',
    },
    {
      type: 'chart',
      kind: 'hbar',
      categories: MOODS.map((m) => `${m.emoji}${zh ? m.label : m.en}`),
      series: { $: 'data.distSeries' },
      caption: zh ? '近七天各心情出现次数' : 'Mood counts over 7 days',
    },
    {
      type: 'actions',
      items: [
        { label: zh ? '撤销今日' : 'Undo today', action: 'clear-today', icon: 'remove' },
      ],
    },
    {
      type: 'list',
      items: { $: 'data.noteHistory' },
    },
    {
      type: 'callout',
      text: { $: 'data.gentle' },
      tone: 'good',
    },
    {
      type: 'actions',
      items: [
        { label: zh ? '换一句' : 'Another', action: 'gentle-next', icon: 'refresh' },
      ],
    },
  ]
  return { v: 2, type: 'stack', title: zh ? '心情温度计' : 'Mood thermometer', children }
}

function noteHistory() {
  return Object.keys(notes)
    .filter((k) => String(notes[k] || '').trim() !== '')
    .sort()
    .reverse()
    .slice(0, 20)
    .map((k) => {
      const m = days[k] !== undefined ? moodOf(days[k]) : null
      return {
        title: String(notes[k]).slice(0, 60),
        subtitle: `${k}${m ? ` · ${m.emoji}${m.label}` : ''}`,
        icon: 'note',
      }
    })
}

// ---- Token 用量统计：自采集、自存储，按时间段汇总 ----
const INITIAL_TOKEN_DAYS = (() => {
  const full = { input: 1300000, cache: 63050000, output: 650000, calls: 1 }
  const half = { input: 650000, cache: 31525000, output: 325000, calls: 1 }
  const days = {}
  for (const d of [
    '2026-11-28', '2026-11-29', '2026-11-30',
    '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05',
    '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09',
  ]) days[d] = { ...half }
  days['2026-12-10'] = { ...full }
  return days
})()

let tokenDays = null

function loadTokenDays() {
  if (tokenDays !== null) return tokenDays
  let raw = null
  try {
    raw = JSON.parse(fs.readFileSync(TOKEN_INDEX, 'utf8'))
  } catch {
    raw = null
  }
  if (raw && raw.initialized === true && raw.days && typeof raw.days === 'object') {
    tokenDays = raw.days
  } else {
    tokenDays = JSON.parse(JSON.stringify(INITIAL_TOKEN_DAYS))
    saveTokenDays()
  }
  return tokenDays
}

function saveTokenDays() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    const tmp = TOKEN_INDEX + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, initialized: true, days: tokenDays }))
    fs.renameSync(tmp, TOKEN_INDEX)
  } catch {
    // 写盘失败不影响当前会话内的统计
  }
}

// 挂载 llm/stream 全局钩子：每次模型调用结束时从流里读 usage 并累加，
// 只透传数据块、不改流协议，对正常对话没有影响。
function installTokenCollector(ctx) {
  try {
    if (typeof ctx.on !== 'function') return
    ctx.on('llm/stream', (options, next) => {
      const atMs = Date.now()
      const source = next()
      return (async function* relay() {
        let latestUsage
        try {
          for await (const chunk of source) {
            // usage 是累计的：message_delta / finish 才带完整输出，取最后一个。
            if (chunk?.type === 'usage' && chunk?.usage !== undefined) latestUsage = chunk.usage
            yield chunk
          }
        } finally {
          if (latestUsage !== undefined) {
            try { accountToken(latestUsage, atMs) } catch { /* 采集失败不影响对话 */ }
          }
        }
      })()
    }, { global: true })
  } catch {
    // 老版本宿主没有这个事件时安静跳过。
  }
}

function accountToken(usage, atMs) {
  const count = (v) => {
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  const input = count(usage?.inputTokens ?? usage?.input)
  const output = count(usage?.outputTokens ?? usage?.output)
  const cache = count(usage?.cacheReadTokens ?? usage?.cacheRead)
  const day = dayKey(new Date(atMs))
  const book = loadTokenDays()
  const rec = book[day] ?? { input: 0, cache: 0, output: 0, calls: 0 }
  rec.input += input
  rec.cache += cache
  rec.output += output
  rec.calls += 1
  book[day] = rec
  saveTokenDays()
  refreshTokenPanel()
}

// 给定时间段，返回需要纳入的日期 key 集合。账本 key 是本地日期字符串（YYYY-MM-DD）。
function periodKeys(period) {
  const now = new Date()
  const today = dayKey(now)
  const keys = new Set()
  if (period === 'today') {
    keys.add(today)
  } else if (period === 'week') {
    // 周一为一周起点：从今天倒推到周一，用字符串日期比较，避免 UTC 解析误差。
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const dow = (d.getDay() + 6) % 7 // 周一=0
    d.setDate(d.getDate() - dow)
    for (let i = 0; i < 7; i++) { keys.add(dayKey(d)); d.setDate(d.getDate() + 1) }
  } else if (period === 'month') {
    const prefix = today.slice(0, 7) // YYYY-MM
    // 全部日期集合在 tokenStatsFor 里按前缀匹配，这里用一个特殊标记。
    keys.add('month:' + prefix)
  }
  return keys
}

function tokenStatsFor(period) {
  const days = loadTokenDays()
  const keys = periodKeys(period)
  const monthPrefix = keys.has('') ? '' : ([...keys].find((k) => k.startsWith('month:')) || '').slice(6)
  const out = { input: 0, cache: 0, output: 0, calls: 0 }
  for (const [date, rec] of Object.entries(days)) {
    if (period === 'month') {
      if (!date.startsWith(monthPrefix)) continue
    } else if (period !== 'all' && !keys.has(date)) continue
    if (!rec || typeof rec !== 'object') continue
    out.input += Number(rec.input) || 0
    // 自有账本字段是 cache；兼容早期可能的 cacheRead 写法。
    out.cache += Number(rec.cache ?? rec.cacheRead) || 0
    out.output += Number(rec.output) || 0
    out.calls += Number(rec.calls) || 0
  }
  const total = out.input + out.cache + out.output
  const pct = (n) => total > 0 ? Math.round(n / total * 1000) / 10 : 0
  return {
    ...out,
    total,
    inputPct: pct(out.input),
    cachePct: pct(out.cache),
    outputPct: pct(out.output),
  }
}

function fmtTokens(n) {
  const v = Number(n) || 0
  if (v >= 100000000) return (v / 100000000).toFixed(2) + ' 亿'
  if (v >= 10000) return (v / 10000).toFixed(1) + ' 万'
  return String(v)
}

function computeData(locale) {
  const zh = !isEn(locale)
  const week = last7()
  const today = days[dayKey()]
  const dist = distribution(week)
  const recorded = week.filter((d) => d.score !== undefined).length
  return {
    // 优先显示正在输入的文字，避免定时刷新把没保存的打字冲掉。
    noteText: typedNote !== '' ? typedNote : String(notes[dayKey()] || ''),
    note: zh
      ? `近七天记了 ${recorded} 天 · 心情是数据，也是天气`
      : `${recorded}/7 days logged · a little weather report of you`,
    todayScore: today === undefined ? -1 : today,
    streak: String(streakOf()),
    temperature: today === undefined ? '—' : `${today}°`,
    todayTone: today === undefined ? 'muted' : (moodOf(today)?.tone ?? 'muted'),
    tip: today === undefined
      ? (zh ? '今天还没记心情，点一下上面的选项就好。' : 'No mood logged today — pick one above.')
      : (zh ? `今天的心情是 ${moodOf(today)?.emoji ?? ''} ${moodOf(today)?.label ?? ''}，想改随时点。` : `Today: ${moodOf(today)?.emoji ?? ''} ${moodOf(today)?.en ?? ''} — tap to change.`),
    trendSeries: [{ name: zh ? '心情温度' : 'Mood', values: week.map((d) => (d.score === undefined ? 0 : d.score)) }],
    distSeries: [{ name: zh ? '天数' : 'Days', values: dist }],
    noteHistory: noteHistory(),
    gentle: zh ? gentleWord.zh : gentleWord.en,
  }
}

function pushData(emit, locale) {
  emit(computeData(locale))
}

// 点选/撤销后，走面板 data 通道直接重推整份数据（和首次渲染同一条路）。
function refreshPanel() {
  if (typeof panelEmit === 'function') {
    try { panelEmit(computeData(panelLocale)) } catch { /* 面板可能已关闭 */ }
  }
}

// 喝水面板：只记今天，跨天自动清零（按日期存，取不到就是 0）。
const WATER_GOAL = 8
let waterEmit = null
let waterLocale = 'zh-CN'

function waterCups() {
  const n = Number(water[dayKey()])
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

function waterView(scope, caps) {
  const zh = !isEn(caps?.locale)
  return {
    v: 2,
    type: 'stack',
    title: zh ? '今日喝水' : 'Water today',
    children: [
      { type: 'metric', label: zh ? '已喝杯数' : 'Cups', value: { $: 'data.cups' }, caption: { $: 'data.goal' }, tone: { $: 'data.tone' } },
      { type: 'progress', value: { $: 'data.cups' }, max: WATER_GOAL, label: zh ? '今日进度' : 'Today', caption: { $: 'data.caption' } },
      { type: 'text', text: { $: 'data.note' }, tone: 'muted' },
      {
        type: 'actions',
        items: [
          { label: zh ? '喝了一杯' : '+1 cup', action: 'water-add', icon: 'add' },
          { label: zh ? '减一杯' : '-1 cup', action: 'water-minus', icon: 'remove' },
        ],
      },
    ],
  }
}

function pushWaterData(emit, locale) {
  const zh = !isEn(locale)
  const n = waterCups()
  emit({
    cups: n,
    goal: zh ? ` / ${WATER_GOAL} 杯` : ` / ${WATER_GOAL}`,
    tone: n >= WATER_GOAL ? 'good' : 'info',
    caption: zh ? `目标 ${WATER_GOAL} 杯` : `Goal ${WATER_GOAL}`,
    note: n >= WATER_GOAL
      ? (zh ? '今天喝够啦，很好。' : 'You’ve had enough today. Nice.')
      : (zh ? '一天 8 杯水，慢慢来。' : '8 cups a day, one at a time.'),
  })
}

function refreshWaterPanel() {
  if (typeof waterEmit === 'function') {
    try { pushWaterData(waterEmit, waterLocale) } catch { /* 面板可能已关闭 */ }
  }
}

// ---- 记账：多笔流水，今日/本周/本月/今年汇总 ----
let entries = []
let bookLoaded = false
let bookEmit = null
let bookLocale = 'zh-CN'
let draftType = 'out'
let draftAmount = ''
let draftNote = ''

function loadBook() {
  if (bookLoaded) return
  bookLoaded = true
  try {
    const raw = JSON.parse(fs.readFileSync(BOOK_INDEX, 'utf8'))
    if (raw && Array.isArray(raw.entries)) entries = raw.entries.filter((e) => e && typeof e.day === 'string')
  } catch {
    entries = []
  }
}

function saveBook() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    const tmp = BOOK_INDEX + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, entries }))
    fs.renameSync(tmp, BOOK_INDEX)
  } catch {
    // 写盘失败不影响当前会话内的查看
  }
}

function fmtMoney(n) {
  const v = Number(n) || 0
  return (Math.round(v * 100) / 100).toFixed(2)
}

// 按时间段汇总收入/支出。period: today|week|month|year|all
function bookSummary(period) {
  const now = new Date()
  const today = dayKey(now)
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7))
  const weekKey = dayKey(weekStart)
  const monthPrefix = today.slice(0, 7)
  const yearPrefix = today.slice(0, 4)
  let income = 0, expense = 0, count = 0
  for (const e of entries) {
    const d = e.day
    let include = false
    if (period === 'all') include = true
    else if (period === 'today') include = d === today
    else if (period === 'week') include = d >= weekKey && d <= today
    else if (period === 'month') include = d.startsWith(monthPrefix)
    else if (period === 'year') include = d.startsWith(yearPrefix)
    if (!include) continue
    const amt = Number(e.amount) || 0
    if (e.type === 'in') income += amt
    else expense += amt
    count++
  }
  return { income, expense, net: income - expense, count }
}

function bookView(scope, caps) {
  const zh = !isEn(caps?.locale)
  return {
    v: 2,
    type: 'stack',
    title: zh ? '记账' : 'Ledger',
    children: [
      {
        type: 'segmented',
        label: zh ? '汇总范围' : 'Period',
        bind: 'data.period',
        options: [
          { label: zh ? '今日' : 'Today', value: 'today' },
          { label: zh ? '本周' : 'Week', value: 'week' },
          { label: zh ? '本月' : 'Month', value: 'month' },
          { label: zh ? '今年' : 'Year', value: 'year' },
          { label: zh ? '全部' : 'All', value: 'all' },
        ],
        onChange: 'book-period',
      },
      {
        type: 'row',
        children: [
          { type: 'metric', label: zh ? '收入' : 'Income', value: { $: 'data.income' }, tone: 'good' },
          { type: 'metric', label: zh ? '支出' : 'Expense', value: { $: 'data.expense' }, tone: 'bad' },
          { type: 'metric', label: zh ? '结余' : 'Net', value: { $: 'data.net' } },
        ],
      },
      { type: 'text', text: { $: 'data.summaryNote' }, tone: 'muted' },
      {
        type: 'segmented',
        label: zh ? '类型' : 'Type',
        bind: 'data.draftType',
        options: [
          { label: zh ? '支出' : 'Expense', value: 'out' },
          { label: zh ? '收入' : 'Income', value: 'in' },
        ],
        onChange: 'book-type',
      },
      {
        type: 'textField',
        label: zh ? '金额' : 'Amount',
        bind: 'data.draftAmount',
        placeholder: zh ? '0.00' : '0.00',
        onChange: 'book-amount',
      },
      {
        type: 'textField',
        label: zh ? '备注' : 'Note',
        bind: 'data.draftNote',
        placeholder: zh ? '花在哪 / 哪来的…' : 'What was it for…',
        maxLength: 80,
        onChange: 'book-note',
      },
      {
        type: 'actions',
        items: [
          { label: zh ? '记一笔' : 'Add entry', action: 'book-add', icon: 'add' },
        ],
      },
      { type: 'text', text: zh ? '最近记录' : 'Recent', tone: 'muted' },
      { type: 'list', items: { $: 'data.recent' } },
    ],
  }
}

function pushBookData(emit, locale) {
  const zh = !isEn(locale)
  const s = bookSummary(bookPeriod)
  const recent = entries.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 12).map((e) => ({
    title: `${e.type === 'in' ? '+' : '-'}${fmtMoney(e.amount)}${e.note ? ` · ${e.note}` : ''}`,
    subtitle: e.day,
    icon: e.type === 'in' ? 'coin' : 'wallet',
    tone: e.type === 'in' ? 'good' : 'muted',
  }))
  emit({
    period: bookPeriod,
    income: `+${fmtMoney(s.income)}`,
    expense: `-${fmtMoney(s.expense)}`,
    net: `${s.net >= 0 ? '+' : ''}${fmtMoney(s.net)}`,
    summaryNote: zh ? `共 ${s.count} 笔 · 结余 ${s.net >= 0 ? '+' : ''}${fmtMoney(s.net)}` : `${s.count} entries · net ${s.net >= 0 ? '+' : ''}${fmtMoney(s.net)}`,
    draftType,
    draftAmount,
    draftNote,
    recent,
  })
}

let bookPeriod = 'today'
function refreshBookPanel() {
  if (typeof bookEmit === 'function') {
    try { pushBookData(bookEmit, bookLocale) } catch { /* 面板可能已关闭 */ }
  }
}

function tokenView(scope, caps) {
  const zh = !isEn(caps?.locale)
  return {
    v: 2,
    type: 'stack',
    title: zh ? 'Token 用量' : 'Token usage',
    children: [
      {
        type: 'segmented',
        label: zh ? '时间段' : 'Period',
        bind: 'data.period',
        options: PERIODS.map((p) => ({ label: zh ? p.zh : p.en, value: p.id })),
        onChange: 'token-period',
      },
      { type: 'text', text: { $: 'data.tokenNote' }, tone: 'muted' },
      {
        type: 'metric',
        label: zh ? '总 token' : 'Total tokens',
        value: { $: 'data.tokenTotal' },
        caption: { $: 'data.tokenCalls' },
      },
      {
        type: 'chart',
        kind: 'donut',
        categories: zh ? ['输入', '缓存命中', '输出'] : ['Input', 'Cache hit', 'Output'],
        series: { $: 'data.tokenSeries' },
        caption: zh ? '三项占比 · 输入=未命中缓存，缓存命中=读缓存' : 'Share · input=cache miss, cache hit=cache read',
      },
      {
        type: 'keyValue',
        items: { $: 'data.tokenRows' },
      },
      {
        type: 'actions',
        items: [{ label: zh ? '刷新' : 'Refresh', action: 'token-refresh', icon: 'refresh' }],
      },
    ],
  }
}

function pushTokenData(emit, locale) {
  const zh = !isEn(locale)
  const s = tokenStatsFor(tokenPeriod)
  const period = PERIODS.find((p) => p.id === tokenPeriod) ?? PERIODS[0]
  emit({
    period: tokenPeriod,
    tokenNote: zh
      ? `${zh ? period.zh : period.en} · 数据来自用量账本，仅供本插件查看`
      : `${period.en} · from the usage ledger`,
    tokenTotal: fmtTokens(s.total),
    tokenCalls: zh ? `共 ${s.calls} 次调用` : `${s.calls} calls`,
    tokenSeries: [{ values: [s.input, s.cache, s.output] }],
    tokenRows: [
      [zh ? '输入（未命中）' : 'Input (miss)', `${fmtTokens(s.input)} · ${s.inputPct}%`],
      [zh ? '缓存命中' : 'Cache hit', `${fmtTokens(s.cache)} · ${s.cachePct}%`],
      [zh ? '输出' : 'Output', `${fmtTokens(s.output)} · ${s.outputPct}%`],
    ],
  })
}

let tokenEmit = null
let tokenLocale = 'zh-CN'
function refreshTokenPanel() {
  if (typeof tokenEmit === 'function') {
    try { pushTokenData(tokenEmit, tokenLocale) } catch { /* 面板可能已关闭 */ }
  }
}

export function apply(ctx) {
  // 自采集：在宿主上下文挂 llm/stream 钩子（inject 内的 ctx 没有 on）。
  installTokenCollector(ctx)
  ctx.inject(['dshGo'], (ctx) => {
    load()
    loadTokenDays()
    loadBook()

    // 「心情」胶囊：直接打开心情面板（顶部有跳往其他功能的入口）。
    ctx.dshGo.on('log-mood', () => ({ open: 'panel:mood' }))

    // 状态条：常驻一行「连续打卡 + 今日温度」，每分钟重画以跨过零点。
    ctx.dshGo.strip('moodStrip', (scope, emit, caps) => {
      stripEmit = emit
      stripScope = scope
      stripCaps = caps
      repaintStrip()
      const timer = setInterval(repaintStrip, 60_000)
      return () => {
        clearInterval(timer)
        if (stripEmit === emit) stripEmit = null
      }
    })

    ctx.dshGo.panel('mood', {
      view: (scope, caps) => moodView(scope, caps),
      data: (scope, emit, caps) => {
        let stopped = false
        panelEmit = emit
        panelLocale = caps?.locale ?? 'zh-CN'
        const paint = () => {
          if (stopped) return
          try { pushData(emit, caps?.locale) } catch { /* 面板可能已关闭 */ }
        }
        paint()
        const timer = setInterval(paint, 60_000)
        return () => {
          stopped = true
          clearInterval(timer)
          if (panelEmit === emit) panelEmit = null
        }
      },
      actions: {
        // 输入框 onChange：把当前文字缓存下来（save-note 兜底用）。
        'note-typed': (scope, event) => {
          const raw = event?.value?.value ?? event?.value ?? event?.selected ?? ''
          typedNote = String(raw ?? '').slice(0, 200)
          return {}
        },
        'save-note': (scope, event) => {
          const raw = event?.value?.value ?? event?.value ?? event?.selected
          const text = (raw === undefined || raw === null ? typedNote : String(raw)).trim().slice(0, 200)
          const zh = !isEn(event?.locale)
          if (text === '') {
            // 允许清空当天备注
            if (notes[dayKey()]) {
              delete notes[dayKey()]
              typedNote = ''
              save()
              refreshPanel()
            }
            return { toast: zh ? '已清空今日备注' : 'Note cleared' }
          }
          notes[dayKey()] = text
          typedNote = text
          save()
          refreshPanel()
          return { toast: zh ? '备注已保存' : 'Note saved' }
        },
        rate: (scope, event) => {
          // App 实测回传选项的完整标签，如 { value: '😕 低落' }；也兼容分数与下标。
          const raw = event?.value?.value ?? event?.value ?? event?.selected ?? event?.index
          const text = String(raw ?? '').trim()
          let score = MOODS.find((m) => text === `${m.emoji} ${m.label}` || text === m.label)?.score
          if (score === undefined && typeof raw === 'number' && Number.isInteger(raw)) {
            score = MOODS[raw]?.score
          }
          if (score === undefined) score = Number(raw)
          if (!MOODS.some((m) => m.score === score)) return { toast: '没记下，请重新选一下' }
          days[dayKey()] = score
          save()
          repaintStrip()
          refreshPanel()
          const zh = !isEn(event?.locale)
          const m = moodOf(score)
          return { toast: zh ? `已记下 ${m.emoji} ${m.label}` : `Logged ${m.emoji} ${m.en}` }
        },
        'clear-today': (scope, event) => {
          if (days[dayKey()] === undefined) return { toast: '今天还没记心情' }
          delete days[dayKey()]
          save()
          repaintStrip()
          refreshPanel()
          const zh = !isEn(event?.locale)
          return { toast: zh ? '已撤销今日心情' : 'Today’s mood cleared' }
        },
        'gentle-next': () => {
          let next = gentleWord
          while (next === gentleWord && GENTLE_WORDS.length > 1) {
            next = GENTLE_WORDS[Math.floor(Math.random() * GENTLE_WORDS.length)]
          }
          gentleWord = next
          refreshPanel()
          return {}
        },
        'go-token': () => ({ open: 'panel:token' }),
        'go-water': () => ({ open: 'panel:water' }),
        'go-book': () => ({ open: 'panel:book' }),
      },
    })

    // Token 用量面板：时间段选择 + 输入/缓存命中/输出占比。
    ctx.dshGo.panel('token', {
      view: (scope, caps) => tokenView(scope, caps),
      data: (scope, emit, caps) => {
        let stopped = false
        tokenEmit = emit
        tokenLocale = caps?.locale ?? 'zh-CN'
        const paint = () => {
          if (stopped) return
          try { pushTokenData(emit, caps?.locale) } catch { /* 面板可能已关闭 */ }
        }
        paint()
        const timer = setInterval(paint, 30_000)
        return () => {
          stopped = true
          clearInterval(timer)
          if (tokenEmit === emit) tokenEmit = null
        }
      },
      actions: {
        'token-period': (scope, event) => {
          const raw = event?.value?.value ?? event?.value ?? event?.selected ?? ''
          const id = String(raw ?? '')
          if (!PERIODS.some((p) => p.id === id)) return { toast: '未知的时间段' }
          tokenPeriod = id
          refreshTokenPanel()
          return {}
        },
        'token-refresh': () => {
          refreshTokenPanel()
          return {}
        },
      },
    })

    // 喝水面板：今日一杯计数，跨天自动清零。
    ctx.dshGo.panel('water', {
      view: (scope, caps) => waterView(scope, caps),
      data: (scope, emit, caps) => {
        let stopped = false
        waterEmit = emit
        waterLocale = caps?.locale ?? 'zh-CN'
        const paint = () => {
          if (stopped) return
          try { pushWaterData(emit, caps?.locale) } catch { /* 面板可能已关闭 */ }
        }
        paint()
        const timer = setInterval(paint, 60_000)
        return () => {
          stopped = true
          clearInterval(timer)
          if (waterEmit === emit) waterEmit = null
        }
      },
      actions: {
        'water-add': (scope, event) => {
          const key = dayKey()
          water[key] = waterCups() + 1
          save()
          refreshWaterPanel()
          const zh = !isEn(event?.locale)
          return { toast: zh ? `记下了，第 ${water[key]} 杯` : `Logged, cup ${water[key]}` }
        },
        'water-minus': (scope, event) => {
          const n = waterCups()
          if (n === 0) return { toast: '今天还没记喝水' }
          const key = dayKey()
          water[key] = n - 1
          save()
          refreshWaterPanel()
          const zh = !isEn(event?.locale)
          return { toast: zh ? '减了一杯' : 'One cup removed' }
        },
      },
    })

    // 记账面板：记一笔（收入/支出+备注），今日/本周/本月/今年/全部汇总。
    ctx.dshGo.panel('book', {
      view: (scope, caps) => bookView(scope, caps),
      data: (scope, emit, caps) => {
        let stopped = false
        bookEmit = emit
        bookLocale = caps?.locale ?? 'zh-CN'
        const paint = () => {
          if (stopped) return
          try { pushBookData(emit, caps?.locale) } catch { /* 面板可能已关闭 */ }
        }
        paint()
        const timer = setInterval(paint, 60_000)
        return () => {
          stopped = true
          clearInterval(timer)
          if (bookEmit === emit) bookEmit = null
        }
      },
      actions: {
        'book-period': (scope, event) => {
          const raw = event?.value?.value ?? event?.value ?? event?.selected ?? ''
          const id = String(raw ?? '')
          if (!['today', 'week', 'month', 'year', 'all'].includes(id)) return {}
          bookPeriod = id
          refreshBookPanel()
          return {}
        },
        'book-type': (scope, event) => {
          const raw = event?.value?.value ?? event?.value ?? event?.selected ?? ''
          draftType = raw === 'in' ? 'in' : 'out'
          refreshBookPanel()
          return {}
        },
        'book-amount': (scope, event) => {
          const raw = event?.value?.value ?? event?.value ?? event?.selected
            ?? scope?.draftAmount ?? scope?.data?.draftAmount ?? ''
          draftAmount = String(raw ?? '')
          return {}
        },
        'book-note': (scope, event) => {
          const raw = event?.value?.value ?? event?.value ?? event?.selected
            ?? scope?.draftNote ?? scope?.data?.draftNote ?? ''
          draftNote = String(raw ?? '').slice(0, 80)
          return {}
        },
        'book-add': (scope, event) => {
          // 输入值可能来自 onChange 缓存，也可能随本次点击一起传来；多路都认。
          const rawAmt = event?.value?.draftAmount ?? event?.value?.value ?? scope?.draftAmount ?? scope?.data?.draftAmount ?? draftAmount
          const rawNote = event?.value?.draftNote ?? scope?.draftNote ?? scope?.data?.draftNote ?? draftNote
          const rawType = event?.value?.draftType ?? scope?.draftType ?? scope?.data?.draftType ?? draftType
          const amount = Number(rawAmt)
          const zh = !isEn(event?.locale)
          if (!Number.isFinite(amount) || amount <= 0) return { toast: zh ? '先填一个大于 0 的金额' : 'Enter an amount above 0' }
          const type = rawType === 'in' ? 'in' : 'out'
          entries.push({
            id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            day: dayKey(),
            type,
            amount: Math.round(amount * 100) / 100,
            note: String(rawNote ?? '').trim().slice(0, 80),
            ts: Date.now(),
          })
          saveBook()
          draftAmount = ''
          draftNote = ''
          refreshBookPanel()
          return { toast: zh ? (type === 'in' ? '收入已记下' : '支出已记下') : 'Entry added' }
        },
      },
    })
  })
}
