// Lưu lead vào 2 nơi trong server/:
//  - leads.csv   : mở bằng Excel (có BOM UTF-8 cho tiếng Việt) – thay cho Google Sheets.
//  - leads.jsonl : mỗi dòng 1 JSON, dùng cho API GET /api/leads.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// Nơi lưu dữ liệu lead — mặc định ngay trong thư mục server/ (đổi bằng DATA_DIR nếu cần).
const DATA_DIR = process.env.DATA_DIR || __dirname

export const CSV_FILE = path.join(DATA_DIR, 'leads.csv')
const JSONL_FILE = path.join(DATA_DIR, 'leads.jsonl')

const HEADER = ['Thời gian', 'Họ tên', 'Điện thoại', 'Email', 'Công ty', 'Dịch vụ', 'Nguồn', 'Trạng thái gửi']

const cell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"'

/** Ghi 1 lead vào CSV + JSONL. Không ném lỗi ra ngoài (chỉ log console). */
export function logLead(data, status) {
  const row = {
    submittedAt: data.submittedAt || new Date().toISOString(),
    name: data.name,
    phone: data.phone,
    email: data.email,
    company: data.company,
    service: data.service,
    source: data.source,
    emailStatus: status,
  }

  try {
    const isNew = !fs.existsSync(CSV_FILE)
    let out = ''
    if (isNew) out += '﻿' + HEADER.map(cell).join(',') + '\n'
    out += [row.submittedAt, row.name, row.phone, row.email, row.company, row.service, row.source, row.emailStatus]
      .map(cell)
      .join(',') + '\n'
    fs.appendFileSync(CSV_FILE, out)
  } catch (e) {
    console.error('Lỗi ghi leads.csv:', e.message)
  }

  try {
    fs.appendFileSync(JSONL_FILE, JSON.stringify(row) + '\n')
  } catch (e) {
    console.error('Lỗi ghi leads.jsonl:', e.message)
  }
}

/** Đọc toàn bộ lead từ JSONL (mới nhất xếp cuối). Trả [] nếu chưa có file. */
export function readLeads() {
  try {
    if (!fs.existsSync(JSONL_FILE)) return []
    return fs
      .readFileSync(JSONL_FILE, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line)
        } catch {
          return null
        }
      })
      .filter(Boolean)
  } catch (e) {
    console.error('Lỗi đọc leads.jsonl:', e.message)
    return []
  }
}
