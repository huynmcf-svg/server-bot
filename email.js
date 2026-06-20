// Dựng & gửi email cảm ơn C-Print qua SMTP (Outlook/Microsoft 365) bằng nodemailer.
// Logo + PDF đọc từ ../chatbot/src/assets (đổi bằng biến môi trường ASSETS_DIR nếu cần).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import nodemailer from 'nodemailer'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ASSETS = process.env.ASSETS_DIR || path.join(__dirname, '..', 'chatbot', 'src', 'assets')
const asset = (f) => path.join(ASSETS, f)
const exists = (f) => fs.existsSync(asset(f))

export const BRAND = {
  name: 'C-Print',
  tagline: 'Giải pháp in ấn kỹ thuật số công nghiệp',
  note: 'Đại diện chính thức Konica Minolta Business Solutions tại Việt Nam',
  website: 'https://c-print.com.vn/',
  facebook: 'https://www.facebook.com/cprintvietnam',
  youtube: 'https://www.youtube.com/@c-print',
  email: 'sales@c-print.com.vn',
  phone: '+84 941 498 866',
  address: 'Số 6, ngõ 167 Phương Mai, Đống Đa, Hà Nội',
  replyTo: 'sales@c-print.com.vn',
  primary: '#2a5688',
  primaryLight: '#3f7cbb',
  navy: '#1d3a5c',
}

const PDF_FILE = 'Ho-so-nang-luc-C-Print.pdf'

/** Đường dẫn PDF hồ sơ năng lực trên đĩa (null nếu thiếu file) — index.js dùng để phục vụ công khai. */
export const PROFILE_PDF = exists(PDF_FILE) ? asset(PDF_FILE) : null

// Link nút "Xem Hồ sơ năng lực": ưu tiên PROFILE_VIEW_URL (vd Google Drive),
// rồi tới PUBLIC_URL của server (PDF do backend phục vụ tại /ho-so-nang-luc.pdf).
// Không có cái nào -> ẨN nút (PDF đã đính kèm sẵn trong email, không trỏ về website nữa).
const PROFILE_URL =
  (process.env.PROFILE_VIEW_URL || '').trim() ||
  ((process.env.PUBLIC_URL || '').trim()
    ? (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '') + '/ho-so-nang-luc.pdf'
    : '')

// Ảnh trong email dùng link host sẵn (imgbb) — không nhúng cid/đính kèm nên danh sách
// file đính kèm của email chỉ có đúng 1 file PDF hồ sơ.
const IMAGES = {
  cprint: 'https://i.ibb.co/DgK0xkjX/c-print.png',
  konica: 'https://i.ibb.co/b9rqt3j/konica.png',
}

// Dải logo đối tác (dưới cùng email).
const PARTNERS = [
  { name: 'Konica Minolta', src: 'https://i.ibb.co/b9rqt3j/konica.png' },
  { name: 'Miyakoshi', src: 'https://i.ibb.co/bGYgR3L/miya.jpg' },
  { name: 'Hanglory', src: 'https://i.ibb.co/qYnHfDJ4/hgl.jpg' },
  { name: 'JMD', src: 'https://i.ibb.co/QjD2qWKY/jmd.jpg' },
  { name: 'Brotech', src: 'https://i.ibb.co/DHSCzYSY/brotech.png' },
]

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function button(label, url, primary) {
  const bg = primary ? BRAND.primary : '#ffffff'
  const color = primary ? '#ffffff' : BRAND.primary
  const border = primary ? BRAND.primary : '#cfdcea'
  return (
    `<a href="${url}" target="_blank" style="display:inline-block;background:${bg};color:${color};` +
    `border:1.5px solid ${border};text-decoration:none;font:600 14px Arial,sans-serif;padding:11px 18px;border-radius:10px;">${label}</a>`
  )
}

function socialLink(label, url) {
  return `<td style="padding:0 8px;"><a href="${url}" target="_blank" style="color:#dce8f5;text-decoration:none;font:600 13px Arial,sans-serif;">${label}</a></td>`
}

export function buildText(data) {
  return [
    `Xin chào ${data.name || 'Anh/Chị'},`,
    '',
    'Cảm ơn Quý Anh/Chị đã dành thời gian ghé thăm gian hàng C-Print & Konica Minolta.',
    '',
    'C-Print ghi nhận thông tin của Quý Anh/Chị:',
    `- Công ty: ${data.company || '-'}`,
    `- Lĩnh vực quan tâm: ${data.service || '-'}`,
    '',
    'Liên hệ:',
    `- Email: ${BRAND.email}`,
    `- Điện thoại: ${BRAND.phone}`,
    `- Địa chỉ: ${BRAND.address}`,
    '',
    `Website: ${BRAND.website}`,
    `Facebook: ${BRAND.facebook}`,
    `YouTube: ${BRAND.youtube}`,
    '',
    'Hồ sơ năng lực C-Print được đính kèm trong email này.',
    'Chúng tôi sẽ liên hệ với Quý Anh/Chị trong thời gian sớm nhất.',
    '',
    'Trân trọng,',
    'C-Print',
  ].join('\n')
}

export function buildHtml(data) {
  const name = esc(data.name || 'Anh/Chị')
  const company = esc(data.company || '—')
  const service = esc(data.service || '—')
  const pdfOk = exists(PDF_FILE)

  // Logo header — ảnh host trên imgbb, alt text hiện thay khi trình mail chặn ảnh.
  const cprintLogo = `<img src="${IMAGES.cprint}" width="84" height="84" alt="C-Print" style="display:block;margin:0 auto;width:84px;height:84px;" />`
  const konicaLogo = `<img src="${IMAGES.konica}" width="146" alt="Konica Minolta" style="display:block;margin:0 auto;width:146px;height:auto;" />`

  const logoBox = (inner) =>
    `<div style="background:#ffffff;border-radius:14px;padding:14px 12px;text-align:center;">${inner}</div>`

  // Tất cả logo CÙNG chiều cao 22px; rộng tự tính theo tỉ lệ gốc (width:auto, KHÔNG ép max-width
  // -> không méo). 5 card cùng width 20% + cùng padding nên ô trắng cũng đều nhau.
  const partnersRow = PARTNERS.map(
    (p) =>
      '<td valign="middle" align="center" width="20%" style="padding:6px 2px;">' +
      '<div style="background:#ffffff;border:1px solid #e6edf4;border-radius:8px;padding:14px 3px;">' +
      `<img src="${p.src}" alt="${esc(p.name)}" height="22" style="height:22px;width:auto;display:block;margin:0 auto;" />` +
      '</div></td>',
  ).join('')

  return (
    '<!doctype html><html><body style="margin:0;padding:0;background:#eef3f8;">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Cảm ơn Anh/Chị đã ghé thăm gian hàng C-Print — hồ sơ năng lực đính kèm bên trong.</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f8;padding:24px 12px;">' +
    '<tr><td align="center">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 8px 30px rgba(21,41,63,.12);font-family:Arial,Helvetica,sans-serif;">' +
    // Header: 2 cột — C-Print | Konica
    `<tr><td style="background:${BRAND.primary};background:linear-gradient(135deg,${BRAND.primaryLight},${BRAND.primary});padding:28px 24px;">` +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
    `<td width="50%" valign="middle" style="padding:0 8px;">${logoBox(cprintLogo)}</td>` +
    `<td width="50%" valign="middle" style="padding:0 8px;">${logoBox(konicaLogo)}</td>` +
    '</tr></table>' +
    `<div style="color:rgba(255,255,255,.92);font:600 14px Arial,sans-serif;letter-spacing:.3px;text-align:center;margin-top:16px;">${esc(BRAND.tagline)}</div>` +
    '</td></tr>' +
    // Body
    '<tr><td style="padding:32px 32px 28px;color:#27313b;font-size:15px;line-height:1.6;">' +
    `<p style="margin:0 0 14px;">Xin chào <b style="color:${BRAND.navy};">${name}</b>,</p>` +
    '<p style="margin:0 0 14px;">Cảm ơn Quý Anh/Chị đã dành thời gian ghé thăm gian hàng <b>C-Print &amp; Konica Minolta</b>.</p>' +
    '<p style="margin:0 0 14px;color:#5b6b7a;">C-Print ghi nhận thông tin của Quý Anh/Chị:</p>' +
    // Info card
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f6fb;border-left:4px solid ${BRAND.primary};border-radius:10px;margin:0 0 22px;">` +
    '<tr><td style="padding:16px 18px;font-size:14px;line-height:1.7;color:#27313b;">' +
    `<span style="color:#7a8a9a;">Công ty:</span> <b>${company}</b><br>` +
    `<span style="color:#7a8a9a;">Lĩnh vực quan tâm:</span> <b>${service}</b>` +
    '</td></tr></table>' +
    '<p style="margin:0 0 16px;">Để tìm hiểu thêm về C-Print &amp; các giải pháp công nghệ ngành in nhãn, bao bì &amp; tem, Quý Anh/Chị có thể tham khảo:</p>' +
    // Buttons — nút "Xem Hồ sơ năng lực" chỉ hiện khi có link PDF thật (không trỏ về website).
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;"><tr>' +
    `<td style="padding-right:10px;">${button('Truy cập Website', BRAND.website, true)}</td>` +
    (PROFILE_URL ? `<td>${button('Xem Hồ sơ năng lực', PROFILE_URL, false)}</td>` : '') +
    '</tr></table>' +
    (pdfOk
      ? '<p style="margin:0 0 16px;padding:12px 14px;background:#fff7ec;border:1px solid #ffe2b8;border-radius:10px;font-size:13.5px;color:#7a5a1e;"><b>Hồ sơ năng lực C-Print (PDF)</b> được đính kèm trong email này.</p>'
      : '') +
    '<p style="margin:0 0 14px;">Chúng tôi sẽ liên hệ với Quý Anh/Chị trong thời gian sớm nhất.</p>' +
    '<p style="margin:18px 0 4px;">Trân trọng,</p>' +
    `<p style="margin:0 0 18px;font-weight:700;color:${BRAND.navy};">C-Print</p>` +
    // Khối liên hệ (dưới chữ ký)
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f6fb;border-radius:10px;margin:0;">' +
    '<tr><td style="padding:14px 18px;font-size:14px;line-height:1.8;color:#27313b;">' +
    `<span style="color:#7a8a9a;">Email:</span> <a href="mailto:${BRAND.email}" style="color:${BRAND.primary};font-weight:700;text-decoration:none;">${esc(BRAND.email)}</a><br>` +
    `<span style="color:#7a8a9a;">Điện thoại:</span> <a href="tel:${BRAND.phone.replace(/\s/g, '')}" style="color:${BRAND.primary};font-weight:700;text-decoration:none;">${esc(BRAND.phone)}</a><br>` +
    `<span style="color:#7a8a9a;">Địa chỉ:</span> ${esc(BRAND.address)}` +
    '</td></tr></table>' +
    '</td></tr>' +
    // Footer
    `<tr><td style="background:${BRAND.navy};padding:22px 24px;text-align:center;">` +
    '<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>' +
    socialLink('Website', BRAND.website) +
    socialLink('Facebook', BRAND.facebook) +
    socialLink('YouTube', BRAND.youtube) +
    '</tr></table>' +
    '<div style="margin-top:14px;color:#aebfd2;font-size:12px;line-height:1.6;">' +
    `© ${new Date().getFullYear()} C-Print — ${esc(BRAND.tagline)}` +
    '</div>' +
    '</td></tr>' +
    // Dải logo đối tác (dưới cùng)
    (partnersRow
      ? '<tr><td style="padding:18px 8px;background:#fafcfe;border-top:1px solid #eef2f6;">' +
        '<div style="color:#7a8a9a;font-size:11.5px;letter-spacing:.6px;text-transform:uppercase;margin-bottom:12px;text-align:center;">Đối tác</div>' +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${partnersRow}</tr></table>` +
        '</td></tr>'
      : '') +
    '</table>' +
    '</td></tr></table>' +
    '</body></html>'
  )
}

let transporter = null
function getTransporter() {
  if (transporter) return transporter
  const port = Number(process.env.SMTP_PORT || 587)
  // secure=true (SSL trực tiếp) cho cổng 465; còn lại dùng STARTTLS. Ép bằng SMTP_SECURE=1/0 nếu cần.
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === '1' : port === 465
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.office365.com',
    port,
    secure,
    requireTLS: !secure, // bắt buộc nâng cấp TLS khi đi cổng STARTTLS (587)
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  })
  return transporter
}

/** Gửi email cảm ơn cho 1 lead. Trả về messageId, ném lỗi nếu thất bại. */
export async function sendThankYouEmail(data) {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    throw new Error('Thiếu SMTP_USER/SMTP_PASS trong .env')
  }

  // Chỉ đính kèm đúng 1 file: PDF hồ sơ năng lực (logo trong email là dạng chữ, không phải ảnh).
  const attachments = []
  if (exists(PDF_FILE)) attachments.push({ filename: 'Ho so nang luc C-Print.pdf', path: asset(PDF_FILE) })

  const info = await getTransporter().sendMail({
    from: { name: BRAND.name, address: process.env.SMTP_USER },
    to: data.email,
    replyTo: BRAND.replyTo || undefined,
    subject: 'Cảm ơn Anh/Chị đã ghé thăm gian hàng C-Print',
    text: buildText(data),
    html: buildHtml(data),
    attachments,
  })
  return info.messageId
}
