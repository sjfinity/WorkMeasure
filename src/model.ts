export const units = ['sqft', 'rft', 'fixed'] as const
export const shapes = ['rectangle', 'circle', 'length', 'fixed'] as const
export type Unit = typeof units[number]
export type Shape = typeof shapes[number]
export type Dimension = { feet: number; inches: number }
export type Deduction = { label: string; mode: 'amount' | 'percent'; value: number }
export type Project = { id: string; name: string }
export type Contractor = Project & { projectId: string }
export type Room = Contractor
export type Rate = { id: string; name: string; unit: Unit; paise: number }
export type Charge = {
  id: string
  rateId: string
  rateName: string
  ratePaise: number
  shape: Shape
  length: Dimension
  width: Dimension
  quantity: number
  deductions: Deduction[]
}
export type Item = {
  id: string
  projectId: string
  contractorId: string
  roomId: string
  title: string
  notes: string
  charges: Charge[]
  verifiedAt: string | null
  createdAt: string
}
export type Photo = { id: string; itemId: string; blob: Blob; width: number; height: number }
export type Payment = { id: string; projectId: string; contractorId: string; date: string; paise: number; notes: string }
export type Records = {
  projects: Project[]
  contractors: Contractor[]
  rooms: Room[]
  rates: Rate[]
  items: Item[]
  photos: Photo[]
  payments: Payment[]
}
export const rateDefaults: Rate[] = [
  { id: 'plain-pu', name: 'Plain PU', unit: 'sqft', paise: 14000 },
  { id: '3d-pu', name: '3D PU', unit: 'sqft', paise: 16000 },
  { id: 'patta-pu', name: 'Patta PU', unit: 'rft', paise: 7000 },
  { id: 'leafing', name: 'Leafing', unit: 'rft', paise: 2000 },
  { id: 'groove', name: 'Groove', unit: 'rft', paise: 1000 },
  { id: 'glossy-pu', name: 'Glossy PU', unit: 'sqft', paise: 14000 },
]
export const shapeNames: Record<Shape, string> = {
  rectangle: 'Rectangle', circle: 'Circle', length: 'Running length', fixed: 'Fixed price',
}
export const unitLabels: Record<Unit, string> = { sqft: 'sq ft', rft: 'rft', fixed: 'piece' }
export const shapeUnits: Record<Shape, Unit> = { rectangle: 'sqft', circle: 'sqft', length: 'rft', fixed: 'fixed' }
export const unitShapes: Record<Unit, Shape[]> = { sqft: ['rectangle', 'circle'], rft: ['length'], fixed: ['fixed'] }
export const blankDimension = (): Dimension => ({ feet: 0, inches: 0 })
export const newId = () => crypto.randomUUID()
export const today = () => {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(value => String(value).padStart(2, '0')).join('-')
}

export function newCharge(rate?: Rate): Charge {
  return {
    id: newId(), rateId: rate?.id ?? '', rateName: rate?.name ?? '',
    ratePaise: rate?.paise ?? 0, shape: unitShapes[rate?.unit ?? 'sqft'][0],
    length: blankDimension(), width: blankDimension(), quantity: 1, deductions: [],
  }
}

export const MAX_PAISE = 100_000_000_000
const roundToPaise = (number: number) => Math.round(number + Number.EPSILON * Math.abs(number))
export const fromRupees = (amount: number) => roundToPaise(amount * 100)
export const toFeet = ({feet, inches}: Dimension) => feet + inches / 12
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
const decimal = new Intl.NumberFormat('en-IN', {maximumFractionDigits: 4})
export const money = (paise: number) => currency.format(paise / 100)
export const measure = (value: number) => decimal.format(value)
export const showDimension = (value: Dimension) => `${value.feet}′ ${measure(value.inches)}″`
export function dimensions(charge: Charge) {
  switch (charge.shape) {
    case 'rectangle': return `${showDimension(charge.length)} × ${showDimension(charge.width)}`
    case 'circle': return `Diameter ${showDimension(charge.length)}`
    case 'length': return showDimension(charge.length)
    case 'fixed': return 'Fixed per piece'
  }
}
export function validDimension(dimension: Dimension): boolean {
  return Number.isInteger(dimension.feet) && dimension.feet >= 0 && dimension.feet <= 100_000
    && Number.isFinite(dimension.inches) && dimension.inches >= 0 && dimension.inches < 12
}
export function calculate(charge: Charge) {
  const length = toFeet(charge.length)
  const grossEach = {
    rectangle: length * toFeet(charge.width),
    circle: Math.PI * (length / 2) ** 2,
    length,
    fixed: 1,
  }[charge.shape]
  const deductedEach = charge.deductions.reduce((total, deduction) =>
    total + (deduction.mode === 'percent' ? grossEach * (deduction.value / 100) : deduction.value), 0)
  const netEach = Math.max(0, grossEach - deductedEach)
  const billable = netEach * charge.quantity
  return { grossEach, deductedEach, netEach, billable, paise: roundToPaise(billable * charge.ratePaise) }
}
export function chargeError(charge: Charge): string | undefined {
  if (!charge.rateId) return 'Choose a rate for every measurement.'
  if (!Number.isInteger(charge.quantity) || charge.quantity < 1 || charge.quantity > 100_000) return 'Enter a whole quantity from 1 to 100,000.'
  if (!validDimension(charge.length) || !validDimension(charge.width)) return 'Use whole feet and inches from 0 up to 12.'
  const {grossEach, deductedEach, paise} = calculate(charge)
  if (!(grossEach > 0)) return 'Enter dimensions greater than zero.'
  if (charge.shape === 'fixed' && charge.deductions.length) return 'Fixed-price lines use the rate and quantity.'
  if (charge.deductions.some(({value, mode}) => !Number.isFinite(value) || value <= 0 || (mode === 'percent' && value > 100))) return 'Enter a positive deduction. Percentages can be up to 100.'
  if (deductedEach - grossEach > Number.EPSILON * Math.max(grossEach, deductedEach) * 8) return 'Deductions exceed the measurement of one piece.'
  if (!Number.isSafeInteger(paise) || paise > MAX_PAISE) return 'This line amount is too large.'
}
export const itemTotal = (item: Item) => item.charges.reduce((total, charge) => total + calculate(charge).paise, 0)
export const ledgerTotals = (items: Item[], payments: Payment[]) => {
  const billed = items.reduce((sum, item) => sum + itemTotal(item), 0)
  const paid = payments.reduce((sum, payment) => sum + payment.paise, 0)
  return { billed, paid, balance: billed - paid }
}
export function rateRevision(item: Item, rate: Rate): Item {
  let changed = false
  const charges = item.charges.map(charge => {
    if (charge.rateId !== rate.id || (charge.rateName === rate.name && charge.ratePaise === rate.paise)) return charge
    changed = true
    return { ...charge, rateName: rate.name, ratePaise: rate.paise }
  })
  return changed ? { ...item, charges, verifiedAt: null } : item
}
