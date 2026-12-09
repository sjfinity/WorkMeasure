import { jsPDF } from 'jspdf'
import { calculate, dimensions, itemTotal, ledgerTotals, measure, money, shapeUnits, unitLabels, type Item, type Payment, type Photo, type Room, type Unit } from './model.ts'

export type Bill = {
  project: string
  contractor: string
  date: string
  items: Item[]
  rooms: Room[]
  photos: Photo[]
  payments: Payment[]
  verifiedOnly: boolean
}

const rupees = (paise: number) => money(paise).replace('₹', 'INR ')
const pdfDimensions = (value: string) => value.replaceAll('′', "'").replaceAll('″', '"').replaceAll('×', ' x ')
const ink = '#172a25'
const muted = '#54645c'
const left = 16
const right = 194
const top = 45
const bottom = 273

export async function createBill(bill: Bill): Promise<Blob> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true })
  doc.setProperties({ title: `WorkMeasure - ${bill.project}`, subject: 'Itemized contractor bill' })
  let y = top
  function font(size: number, emphasis = false, color = ink) {
    doc.setFont('helvetica', emphasis ? 'bold' : 'normal')
    doc.setTextColor(color)
    doc.setFontSize(size)
  }
  function heading() {
    doc.setFillColor(ink)
    doc.rect(0, 0, 210, 34, 'F')
    font(18, true, '#ffffff')
    doc.text('WorkMeasure', left, 15)
    font(9, false, '#e7f4ce')
    doc.text('ITEMIZED CONTRACTOR BILL', left, 23)
    doc.text(bill.date, right, 23, { align: 'right' })
  }
  function page() {
    doc.addPage()
    heading()
    y = top
  }
  function reserve(height: number) {
    if (y + height > bottom) page()
  }
  function text(value: string, size = 10, bold = false, color = ink, indent = 0, width = right - left - indent) {
    font(size, bold, color)
    const lines: string[] = doc.splitTextToSize(value, width)
    const lineHeight = size * 0.47 + 0.9
    for (const line of lines) {
      reserve(lineHeight)
      doc.text(line, left + indent, y)
      y += lineHeight
    }
  }
  function rule() {
    doc.setDrawColor('#cad4cb')
    doc.line(left, y, right, y)
    y += 6
  }
  function amountRow(label: string, amount: number, bold = false, detail?: string) {
    reserve(detail ? 16 : 9)
    font(bold ? 12 : 10, bold)
    const lines: string[] = doc.splitTextToSize(label, 116)
    doc.text(rupees(amount), right, y, { align: 'right' })
    for (const line of lines) {
      reserve(6)
      doc.text(line, left, y)
      y += 6
    }
    if (detail) text(detail, 9, false, muted)
  }
  heading()
  text(bill.project, 19, true)
  text(bill.contractor, 12, true)
  const verified = bill.items.filter(item => item.verifiedAt).length
  text(`${bill.items.length} items  |  ${verified} verified  |  ${bill.verifiedOnly ? 'Verified items only' : 'All items'}`, 10, false, muted)
  if (!bill.verifiedOnly && verified < bill.items.length) text('This bill includes measurements pending verification.', 9, false, muted)
  y += 5
  rule()

  const photosByItem = new Map<string, Photo[]>()
  for (const photo of bill.photos) {
    const group = photosByItem.get(photo.itemId) ?? []
    group.push(photo)
    photosByItem.set(photo.itemId, group)
  }
  const rooms = new Map(bill.rooms.map(room => [room.id, room.name]))
  const categories = new Map<string, {name: string; unit: Unit; ratePaise: number; quantity: number; total: number}>()
  for (const [index, item] of bill.items.entries()) {
    reserve(33)
    amountRow(`${index + 1}. ${item.title}`, itemTotal(item), true)
    text(`${rooms.get(item.roomId) ?? 'Room'}  |  ${item.verifiedAt ? 'Verified' : 'Pending verification'}`, 9, false, muted)
    for (const charge of item.charges) {
      const result = calculate(charge)
      const unit = shapeUnits[charge.shape]
      const unitLabel = unitLabels[unit]
      const detail = `${pdfDimensions(dimensions(charge))}  |  Qty ${charge.quantity}  |  ${measure(result.billable)} ${unitLabel} @ ${rupees(charge.ratePaise)}`
      const key = JSON.stringify([charge.rateName, unit, charge.ratePaise])
      const category = categories.get(key) ?? {name: charge.rateName, unit, ratePaise: charge.ratePaise, quantity: 0, total: 0}
      category.quantity += result.billable
      category.total += result.paise
      categories.set(key, category)
      amountRow(charge.rateName, result.paise, false, detail)
      for (const deduction of charge.deductions) {
        text(`Less ${deduction.label.trim() || 'deduction'}: ${measure(deduction.value)}${deduction.mode === 'percent' ? '%' : ' ' + unitLabel} per piece`, 9, false, muted, 3)
      }
    }
    if (item.notes.trim()) text(item.notes, 9, false, muted)

    const images = photosByItem.get(item.id) ?? []
    for (let i = 0; i < images.length; i += 3) {
      reserve(49)
      if (y === top) text(`${index + 1}. ${item.title} (photos)`, 10, true)
      const group = images.slice(i, i + 3)
      const col = 57
      const boxHeight = 40
      for (const [column, photo] of group.entries()) {
        const ratio = Math.min(col / photo.width, boxHeight / photo.height)
        const width = photo.width * ratio
        const height = photo.height * ratio
        const x = left + column * (col + 3)
        doc.setFillColor('#f0f4ee')
        doc.roundedRect(x, y, col, boxHeight, 1.5, 1.5, 'F')
        doc.addImage(new Uint8Array(await photo.blob.arrayBuffer()), 'JPEG', x + (col - width) / 2, y + (boxHeight - height) / 2, width, height)
      }
      y += boxHeight + 5
    }
    rule()
  }

  page()
  text('Final summary', 18, true)
  text('Work charges by rate', 11, true)
  y += 3
  for (const category of categories.values()) {
    amountRow(category.name, category.total, false,
      `${measure(category.quantity)} ${unitLabels[category.unit]} @ ${rupees(category.ratePaise)}`)
  }
  if (bill.payments.length) {
    reserve(23)
    y += 4
    rule()
    text('Payments recorded', 12, true)
    for (const payment of bill.payments) amountRow(payment.date, payment.paise, false, payment.notes)
  }
  reserve(40)
  rule()
  const {billed, paid, balance} = ledgerTotals(bill.items, bill.payments)
  amountRow('Total work cost', billed, true)
  amountRow('Payments received', paid, true)
  amountRow(balance < 0 ? 'Credit balance' : 'Balance due', Math.abs(balance), true)
  if (bill.verifiedOnly && bill.payments.length) text('All logged contractor payments are included in this verified-only balance.', 9, false, muted)
  text('Line totals are rounded to paise before summing.', 9, false, muted)

  const pages = doc.getNumberOfPages()
  for (let index = 1; index <= pages; index++) {
    doc.setPage(index)
    font(8, false, muted)
    doc.text('WorkMeasure', left, 286)
    doc.text(`${index} / ${pages}`, right, 286, { align: 'right' })
  }
  return doc.output('blob')
}
