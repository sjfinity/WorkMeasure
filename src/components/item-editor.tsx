import { Camera, Circle, Images, Minus, Plus, RectangleHorizontal, Ruler, Tag, Trash2, X } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { calculate, chargeError, measure, money, newCharge, shapeNames, shapeUnits, unitLabels, unitShapes, type Charge, type Contractor, type Dimension, type Item, type Photo, type Rate, type Room } from '../model.ts'
import { preparePhoto, message } from '../files.ts'
import { PhotoThumb } from './photo.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'
import { Input, Select, Textarea } from './ui/field.tsx'

type Props = {
  item: Item
  existing: boolean
  photos: Photo[]
  rates: Rate[]
  contractors: Contractor[]
  rooms: Room[]
  close: () => void
  save: (item: Item, photos: Photo[], continueAdding: boolean) => Promise<void>
}
const shapeIcons = { rectangle: RectangleHorizontal, circle: Circle, length: Ruler, fixed: Tag }

function DimensionFields({label, value, change}: {label: string; value: Dimension; change: (value: Dimension) => void}) {
  return <fieldset className="dimensions">
    <legend>{label}</legend>
    <div className="field-pair">
      <label><span className="sr-only">{label} in feet</span><Input type="number" inputMode="numeric" aria-label={`${label} in feet`}
        placeholder="0" min="0" max="100000" step="1" value={value.feet || ''} onChange={event => change({...value, feet: +event.target.value})} /><span>ft</span></label>
      <label><span className="sr-only">{label} in inches</span><Input type="number" inputMode="decimal" aria-label={`${label} in inches`}
        placeholder="0" min="0" max="11.999999" step="any" value={value.inches || ''} onChange={event => change({...value, inches: +event.target.value})} /><span>in</span></label>
    </div>
  </fieldset>
}

export function ItemEditor(props: Props) {
  const {rates, contractors, rooms, existing, save, close} = props
  const [item, setItem] = useState(props.item)
  const [photos, setPhotos] = useState(props.photos)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const gallery = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)

  const updateCharge = (id: string, update: Partial<Charge>) =>
    setItem(current => ({...current, charges: current.charges.map(charge => charge.id === id ? {...charge, ...update} : charge)}))

  async function addPhotos(files: FileList | null) {
    if (!files?.length || busy) return
    const available = 6 - photos.length
    setError(files.length > available ? 'A work item can hold up to six photos.' : '')
    setBusy(true)
    try {
      for (const file of Array.from(files).slice(0, available)) {
        const photo = await preparePhoto(file, item.id)
        setPhotos(previous => [...previous, photo])
      }
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const invalid = item.charges.map(chargeError).find(Boolean)
    if (!item.title.trim() || invalid) {
      setError(invalid ?? 'Enter a name for this item.')
      return
    }
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    setError('')
    setBusy(true)
    try {
      await save({...item, title: item.title.trim(), notes: item.notes.trim()}, photos, submitter?.getAttribute('value') === 'another')
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }

  const subtotal = item.charges.reduce((sum, charge) => sum + calculate(charge).paise, 0)
  return <Dialog title={existing ? 'Edit work item' : 'Add work item'} close={() => { if (!busy) close() }} wide>
    <form onSubmit={submit}>
      <div className="dialog-body stack">
        <section className="photo-editor" aria-label="Item photos">
          <div className="photo-editor-head">
            <div><h3>Photos</h3><p>{photos.length} of 6 attached</p></div>
            <div className="button-group">
              <Button variant="secondary" size="small" disabled={busy || photos.length >= 6} onClick={() => camera.current?.click()}><Camera size={18} /> Camera</Button>
              <Button variant="secondary" size="small" disabled={busy || photos.length >= 6} onClick={() => gallery.current?.click()}><Images size={18} /> Gallery</Button>
            </div>
          </div>
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={event => { void addPhotos(event.target.files); event.target.value = '' }} />
          <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={event => { void addPhotos(event.target.files); event.target.value = '' }} />
          {!!photos.length && <div className="photo-strip">{photos.map((photo, index) => <div className="photo-tile" key={photo.id}>
            <PhotoThumb photo={photo} alt={`Attached photo ${index + 1}`} />
            <Button size="icon" variant="secondary" aria-label={`Remove photo ${index + 1}`} disabled={busy}
              onClick={() => setPhotos(previous => previous.filter(file => file.id !== photo.id))}><X size={16} /></Button>
          </div>)}</div>}
        </section>
        <label className="field">Item name<Input required maxLength={120} placeholder="e.g. Fluted panel below window" value={item.title} onChange={event => setItem({...item, title: event.target.value})} /></label>
        <div className="form-grid">
          <label className="field">Contractor<Select required value={item.contractorId} onChange={event => setItem({...item, contractorId: event.target.value})}>
            {contractors.map(contractor => <option key={contractor.id} value={contractor.id}>{contractor.name}</option>)}
          </Select></label>
          <label className="field">Room<Select required value={item.roomId} onChange={event => setItem({...item, roomId: event.target.value})}>
            {rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
          </Select></label>
        </div>
        {item.charges.map((charge, index) => {
          const rate = rates.find(candidate => candidate.id === charge.rateId)
          const unit = shapeUnits[charge.shape]
          const result = calculate(charge)
          return <section className="charge stack" key={charge.id} aria-label={`Measurement ${index + 1}`}>
            <div className="row-between"><h3>Measurement {item.charges.length > 1 ? index + 1 : ''}</h3>
              {item.charges.length > 1 && <Button size="icon" variant="ghost" aria-label={`Remove measurement ${index + 1}`}
                onClick={() => setItem({...item, charges: item.charges.filter(line => line.id !== charge.id)})}><Trash2 size={18} /></Button>}
            </div>
            <label className="field">Rate type<Select required value={charge.rateId} onChange={event => {
              const next = rates.find(candidate => candidate.id === event.target.value)
              if (!next) return
              const shape = shapeUnits[charge.shape] === next.unit ? charge.shape : unitShapes[next.unit][0]
              const saved = existing ? props.item.charges.find(line => line.id === charge.id && line.rateId === next.id) : undefined
              updateCharge(charge.id, { rateId: next.id, rateName: saved?.rateName ?? next.name, ratePaise: saved?.ratePaise ?? next.paise, shape,
                deductions: shapeUnits[charge.shape] === next.unit ? charge.deductions : [] })
            }}>
              <option value="" disabled>Choose a rate</option>
              {rates.map(rate => <option key={rate.id} value={rate.id}>{rate.name} · {money(rate.paise)} / {unitLabels[rate.unit]}</option>)}
            </Select></label>
            {rate && (rate.paise !== charge.ratePaise || rate.name !== charge.rateName) && <p className="muted-text">Saved rate {charge.rateName} · {money(charge.ratePaise)} / {unitLabels[unit]}</p>}
            <div className="shape-control" aria-label="Measurement shape">
              {unitShapes[unit].map(shape => {
                const Icon = shapeIcons[shape]
                return <Button key={shape} variant={charge.shape === shape ? 'default' : 'secondary'} size="small" aria-pressed={charge.shape === shape}
                  onClick={() => updateCharge(charge.id, {shape})}><Icon size={17} /> {shapeNames[shape]}</Button>
              })}
            </div>
            <div className="form-grid dimensions-grid">
              {charge.shape !== 'fixed' && <DimensionFields label={charge.shape === 'circle' ? 'Diameter' : 'Length'} value={charge.length}
                change={length => updateCharge(charge.id, {length})} />}
              {charge.shape === 'rectangle' && <DimensionFields label="Width" value={charge.width}
                change={width => updateCharge(charge.id, {width})} />}
              <label className="field">Quantity<Input required type="number" inputMode="numeric" min="1" max="100000" step="1" value={charge.quantity || ''}
                onChange={event => updateCharge(charge.id, {quantity: +event.target.value})} /></label>
            </div>
            {charge.deductions.map((deduction, deductionIndex) => {
              const change = (update: Partial<typeof deduction>) => updateCharge(charge.id, { deductions: charge.deductions.map(
                (line, index) => index === deductionIndex ? {...line, ...update} : line) })
              return <div className="deduction" key={deductionIndex}>
                <label className="field">Deduction label<Input maxLength={100} value={deduction.label} placeholder="e.g. Unpainted area"
                  onChange={event => change({label: event.target.value})} /></label>
                <label className="field">Deduct per piece<Select value={deduction.mode} onChange={event => change({mode: event.target.value === 'percent' ? 'percent' : 'amount'})}>
                  <option value="amount">{unitLabels[unit]}</option><option value="percent">Percentage</option>
                </Select></label>
                <label className="field">Value<Input required type="number" inputMode="decimal" min="0" step="any" max={deduction.mode === 'percent' ? 100 : undefined}
                  value={deduction.value || ''} onChange={event => change({value: +event.target.value})} /></label>
                <Button size="icon" variant="ghost" aria-label={`Remove deduction ${deductionIndex + 1}`} onClick={() => updateCharge(charge.id, {
                  deductions: charge.deductions.filter((_, index) => index !== deductionIndex),
                })}><Minus size={17} /></Button>
              </div>
            })}
            <div className="row-between charge-total">
              {charge.shape !== 'fixed' && charge.deductions.length < 30 && <Button size="small" variant="ghost"
                onClick={() => updateCharge(charge.id, {deductions: [...charge.deductions, {label: '', mode: 'percent', value: 0}]})}><Plus size={16} /> Deduction</Button>}
              <span>{measure(result.billable)} {unitLabels[unit]} · <strong>{money(result.paise)}</strong></span>
            </div>
          </section>
        })}
        {item.charges.length < 20 && <Button variant="secondary" onClick={() => setItem({...item, charges: [...item.charges, newCharge(rates[0])]})}><Plus size={18} /> Add measurement</Button>}
        <label className="field">Notes<Textarea maxLength={1200} rows={2} value={item.notes} placeholder="Optional site details"
          onChange={event => setItem({...item, notes: event.target.value})} /></label>
        {existing && !!item.verifiedAt && <p className="muted-text">Saving changes sends this item back for verification.</p>}
        {!!error && <p role="alert" className="error">{error}</p>}
      </div>
      <footer className="dialog-foot">
        <div className="editor-subtotal"><span>Item total</span><strong>{money(subtotal)}</strong></div>
        <div className="button-group">
          {!existing && <Button type="submit" value="another" variant="secondary" disabled={busy}>Save & add another</Button>}
          <Button type="submit" value="save" disabled={busy}>{busy ? 'Working…' : 'Save item'}</Button>
        </div>
      </footer>
    </form>
  </Dialog>
}
