// Backend C-Print: nhận lead từ chatbot -> lưu CSV/JSONL -> gửi email cảm ơn (SMTP) -> API quản trị.
// Chạy trong thư mục server/: npm start   (đọc biến môi trường từ .env qua cờ --env-file)
//
// Endpoint:
//   GET  /api/health      kiểm tra server + cấu hình SMTP
//   POST /api/lead        nhận lead từ chatbot (JSON hoặc text/plain)
//   GET  /api/leads       danh sách lead (cần ADMIN_TOKEN)
//   GET  /api/leads.csv   tải file CSV (cần ADMIN_TOKEN)
//   GET  /*               phục vụ bản build dist/ nếu có (deploy 1 server duy nhất)

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { PROFILE_PDF, sendThankYouEmail } from './email.js'
import { CSV_FILE, logLead, readLeads } from './log.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// Bản build frontend (chatbot/dist) — đổi bằng biến môi trường DIST_DIR nếu cần.
const DIST = process.env.DIST_DIR || path.join(__dirname, '..', 'chatbot', 'dist')

const app = express()
app.disable('x-powered-by')
// Đặt TRUST_PROXY=1 khi chạy sau reverse proxy (nginx...) để req.ip lấy đúng IP khách.
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', true)

// CORS (cho phép frontend ở origin khác gọi tới; xử lý preflight OPTIONS).
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', process.env.CORS_ORIGIN || '*')
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

app.use(express.json({ limit: '100kb' }))
app.use(express.text({ type: 'text/plain', limit: '100kb' })) // hỗ trợ frontend gửi text/plain (no-cors)

// ---------------------------------------------------------------- helpers

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function parseBody(req) {
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body)
    } catch {
      return {}
    }
  }
  return req.body || {}
}

/** Cắt chuỗi về độ dài an toàn, bỏ ký tự điều khiển. */
const clean = (v, max) =>
  String(v ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, max)

/** Chuẩn hoá payload về đúng dạng Lead của frontend (src/lead.ts). */
function normalizeLead(raw) {
  const submittedAt = new Date(raw.submittedAt ?? '')
  return {
    name: clean(raw.name, 120),
    phone: clean(raw.phone, 30),
    email: clean(raw.email, 200).toLowerCase(),
    company: clean(raw.company, 200),
    service: clean(raw.service, 200),
    submittedAt: Number.isNaN(submittedAt.getTime()) ? new Date().toISOString() : submittedAt.toISOString(),
    source: clean(raw.source, 500),
  }
}

/** Kiểm tra theo đúng luật của UI: có tên + ít nhất 1 kênh liên hệ hợp lệ. */
function validateLead(lead) {
  const errors = []
  if (!lead.name) errors.push('thiếu họ tên')
  const phoneOk = lead.phone.replace(/\D/g, '').length >= 6
  const emailOk = EMAIL_RE.test(lead.email)
  if (!phoneOk && !emailOk) errors.push('cần số điện thoại hoặc email hợp lệ')
  return errors
}

// Chống spam đơn giản: tối đa RATE_LIMIT lead / IP / phút (in-memory, đủ cho 1 gian hàng).
const RATE_LIMIT = Number(process.env.RATE_LIMIT || 10)
const RATE_WINDOW_MS = 60_000
const hits = new Map() // ip -> [timestamps]

function rateLimited(ip) {
  const now = Date.now()
  const list = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS)
  list.push(now)
  hits.set(ip, list)
  if (hits.size > 1000) {
    for (const [k, v] of hits) if (v.every((t) => now - t >= RATE_WINDOW_MS)) hits.delete(k)
  }
  return list.length > RATE_LIMIT
}

/** Chặn endpoint quản trị bằng ADMIN_TOKEN (.env). Nhận qua header Bearer hoặc ?token=. */
function requireAdmin(req, res, next) {
  const token = (process.env.ADMIN_TOKEN || '').trim()
  if (!token) {
    return res.status(503).json({ ok: false, error: 'Chưa cấu hình ADMIN_TOKEN trong .env' })
  }
  const got = (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || String(req.query.token || '')
  if (got !== token) return res.status(401).json({ ok: false, error: 'Sai hoặc thiếu token' })
  next()
}

/** Đẩy lead sang Google Sheet qua webhook Apps Script (SHEET_WEBHOOK_URL). Lỗi KHÔNG làm hỏng request. */
async function pushToSheet(lead, emailStatus) {
  const url = (process.env.SHEET_WEBHOOK_URL || '').trim()
  if (!url) return
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...lead, emailStatus }),
    })
    if (!r.ok) console.error('Google Sheet trả lỗi HTTP ' + r.status)
  } catch (e) {
    console.error('Lỗi đẩy Google Sheet:', e && e.message ? e.message : e)
  }
}

// ---------------------------------------------------------------- API

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    uptime: Math.round(process.uptime()),
    smtp: Boolean(process.env.SMTP_USER && process.env.SMTP_PASS),
    sheet: Boolean((process.env.SHEET_WEBHOOK_URL || '').trim()),
  })
})

app.post('/api/lead', async (req, res) => {
  if (rateLimited(req.ip)) {
    return res.status(429).json({ ok: false, error: 'Quá nhiều yêu cầu, vui lòng thử lại sau ít phút.' })
  }

  const lead = normalizeLead(parseBody(req))
  const errors = validateLead(lead)
  if (errors.length) {
    return res.status(400).json({ ok: false, error: 'Lead không hợp lệ: ' + errors.join(', ') })
  }

  // Gửi email cảm ơn nếu có email hợp lệ; lỗi gửi mail KHÔNG làm mất lead (vẫn ghi log + trả ok).
  let status
  if (!EMAIL_RE.test(lead.email)) {
    status = 'Bỏ qua (email trống/không hợp lệ)'
  } else {
    try {
      status = 'OK (SMTP) ' + (await sendThankYouEmail(lead))
    } catch (e) {
      status = 'Lỗi gửi mail: ' + (e && e.message ? e.message : e)
      console.error(status)
    }
  }

  logLead(lead, status)
  await pushToSheet(lead, status) // ghi Google Sheet (nếu có cấu hình SHEET_WEBHOOK_URL)
  res.json({ ok: true, email: status })
})

app.get('/api/leads', requireAdmin, (_req, res) => {
  const leads = readLeads()
  res.json({ ok: true, count: leads.length, leads })
})

app.get('/api/leads.csv', requireAdmin, (_req, res) => {
  if (!fs.existsSync(CSV_FILE)) return res.status(404).json({ ok: false, error: 'Chưa có lead nào' })
  // dotfiles:'allow' để vẫn tải được khi dự án nằm trong thư mục có dấu chấm.
  res.download(CSV_FILE, 'leads.csv', { dotfiles: 'allow' })
})

app.use('/api', (_req, res) => res.status(404).json({ ok: false, error: 'Không tìm thấy endpoint' }))

// Hồ sơ năng lực công khai — đích của nút "Xem Hồ sơ năng lực" trong email
// (đặt PUBLIC_URL trong .env trỏ tới địa chỉ công khai của server này).
if (PROFILE_PDF) {
  app.get('/ho-so-nang-luc.pdf', (_req, res) =>
    res.sendFile(PROFILE_PDF, { dotfiles: 'allow', headers: { 'Content-Disposition': 'inline' } }),
  )
}

// ---------------------------------------------------------------- frontend (dist/)

if (fs.existsSync(path.join(DIST, 'index.html'))) {
  app.use(express.static(DIST))
  // SPA fallback: mọi đường dẫn GET còn lại trả về index.html.
  app.get(/^\/(?!api(\/|$)).*/, (_req, res) => res.sendFile(path.join(DIST, 'index.html')))
} else {
  app.get('/', (_req, res) =>
    res
      .type('text')
      .send('C-Print lead server đang chạy. Chạy `npm run build` để server phục vụ luôn giao diện chatbot.'),
  )
}

// Bắt lỗi chung: body JSON hỏng -> 400, còn lại -> 500.
app.use((err, _req, res, _next) => {
  const status = err?.type === 'entity.parse.failed' ? 400 : err?.status || 500
  if (status >= 500) console.error('Lỗi không mong muốn:', err)
  res.status(status).json({ ok: false, error: status === 400 ? 'Dữ liệu gửi lên không hợp lệ' : 'Lỗi máy chủ' })
})

const PORT = Number(process.env.PORT || 3000)
app.listen(PORT, () => {
  const provider = process.env.SMTP_USER ? `SMTP ${process.env.SMTP_USER}` : '⚠ CHƯA cấu hình SMTP_USER/SMTP_PASS'
  const admin = process.env.ADMIN_TOKEN ? 'bật (/api/leads)' : 'tắt (thiếu ADMIN_TOKEN)'
  console.log(`C-Print server: http://localhost:${PORT}  | gửi qua: ${provider}  | API quản trị: ${admin}`)
})
