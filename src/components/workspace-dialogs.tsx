import { Download, FileText, Share2, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createBackup, readBackup } from '../backup.ts'
import { db } from '../db.ts'
import { fileName, message } from '../files.ts'
import { MAX_PAISE, fromRupees, ledgerTotals, money, newId, today, unitLabels, units, type Payment, type Project, type Rate, type Records, type Unit } from '../model.ts'
import type { Bill } from '../pdf.ts'
import { Button, buttonVariants } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'
import { Input, Select } from './ui/field.tsx'

type Common = { close: () => void; notify: (text: string) => void }

function useSubmission() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  async function run(action: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try { await action() } catch (error) { setError(message(error)) }
    finally { locked.current = false; setBusy(false) }
  }
  return { busy, error, run }
}

function FormDialog({title, close, submission, submit, label, children}: {
  title: string; close: () => void; submission: ReturnType<typeof useSubmission>; submit: (values: FormData) => Promise<void>; label: string; children: ReactNode
}) {
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void submission.run(() => submit(data))
  }
  return <Dialog title={title} close={() => { if (!submission.busy) close() }}>
    <form onSubmit={onSubmit}>
      <div className="dialog-body stack">{children}{submission.error && <p role="alert" className="error">{submission.error}</p>}</div>
      <footer className="dialog-foot end"><Button type="submit" disabled={submission.busy}>{submission.busy ? 'Saving…' : label}</Button></footer>
    </form>
  </Dialog>
}

const valueOf = (data: FormData, field: string) => String(data.get(field) ?? '').trim()
function nameOf(data: FormData, field: string) {
  const name = valueOf(data, field)
  if (!name) throw new Error('Fill in each required name.')
  return name
}

export function ProjectDialog({close, notify, select}: Common & {select: (project: string, contractor: string) => void}) {
  const submission = useSubmission()
  return <FormDialog title="New project" close={close} submission={submission} label="Create project" submit={async data => {
    const project = {id: newId(), name: nameOf(data, 'project')}
    const contractor = {id: newId(), projectId: project.id, name: nameOf(data, 'contractor')}
    const room = {id: newId(), projectId: project.id, name: nameOf(data, 'room')}
    await db.transaction('rw', [db.projects, db.contractors, db.rooms], async () => {
      await db.projects.add(project)
      await db.contractors.add(contractor)
      await db.rooms.add(room)
    })
    select(project.id, contractor.id)
    close()
    notify('Project created.')
  }}>
    <label className="field">Project name<Input name="project" maxLength={100} required placeholder="e.g. Abhyudaya · PU paint" /></label>
    <label className="field">First contractor<Input name="contractor" maxLength={100} required placeholder="Contractor name" /></label>
    <label className="field">First room or area<Input name="room" maxLength={100} required defaultValue="General" /></label>
  </FormDialog>
}

export function AddNameDialog({kind, projectId, close, notify, onSaved}: Common & {
  kind: 'room' | 'contractor'; projectId: string; onSaved: (id: string) => void
}) {
  const submission = useSubmission()
  return <FormDialog title={`Add ${kind}`} close={close} submission={submission} label={`Save ${kind}`} submit={async data => {
    const table = kind === 'room' ? db.rooms : db.contractors
    const name = nameOf(data, 'name')
    const id = newId()
    await db.transaction('rw', [table, db.projects], async () => {
      if (!(await db.projects.get(projectId))) throw new Error('This project is no longer available.')
      const duplicates = await table.where('projectId').equals(projectId).filter(row => row.name.toLowerCase() === name.toLowerCase()).count()
      if (duplicates) throw new Error(`That ${kind} already exists in this project.`)
      await table.add({id, projectId, name})
    })
    onSaved(id)
    close()
    notify(kind === 'room' ? 'Room added.' : 'Contractor added.')
  }}>
    <label className="field">{kind === 'room' ? 'Room or area name' : 'Contractor name'}<Input name="name" maxLength={100} required /></label>
  </FormDialog>
}

export function RenameDialog({kind, record, projectId, close, notify}: Common & {
  kind: 'project' | 'room' | 'contractor'; record: Project; projectId: string
}) {
  const submission = useSubmission()
  return <FormDialog title={`Rename ${kind}`} close={close} submission={submission} label="Save name" submit={async data => {
    const name = nameOf(data, 'name')
    if (kind === 'project') {
      if (!(await db.projects.update(record.id, {name}))) throw new Error('This project is no longer available.')
    } else {
      const table = kind === 'room' ? db.rooms : db.contractors
      await db.transaction('rw', table, async () => {
        const row = await table.get(record.id)
        if (row?.projectId !== projectId) throw new Error(`This ${kind} is no longer available.`)
        const duplicates = await table.where('projectId').equals(projectId)
          .filter(row => row.id !== record.id && row.name.toLowerCase() === name.toLowerCase()).count()
        if (duplicates) throw new Error(`That ${kind} name already exists in this project.`)
        await table.update(record.id, {name})
      })
    }
    close()
    notify('Name saved.')
  }}>
    <label className="field">Name<Input name="name" maxLength={100} required defaultValue={record.name} /></label>
  </FormDialog>
}

export function RateDialog({rate, close, notify}: Common & {rate?: Rate}) {
  const submission = useSubmission()
  return <FormDialog title={rate ? 'Edit rate' : 'New rate'} close={close} submission={submission} label="Save rate" submit={async values => {
    const name = nameOf(values, 'name')
    const amount = valueOf(values, 'amount')
    const paise = fromRupees(Number(amount))
    if (!amount || !Number.isSafeInteger(paise) || paise < 0 || paise > MAX_PAISE) throw new Error('Enter a valid rate.')
    const unit = rate?.unit ?? valueOf(values, 'unit') as Unit
    if (!units.includes(unit)) throw new Error('Choose a measurement unit.')
    const count = await db.saveRate({id: rate?.id ?? newId(), name, unit, paise}, values.has('retroactive'))
    close()
    notify(count ? `Rate saved. ${count} work ${count === 1 ? 'item needs' : 'items need'} verification.` : 'Rate saved.')
  }}>
    <label className="field">Rate name<Input name="name" maxLength={80} required defaultValue={rate?.name} placeholder="e.g. Matte PU" /></label>
    <div className="form-grid">
      <label className="field">Rate (₹)<Input name="amount" type="number" inputMode="decimal" step="0.01" min="0" max={MAX_PAISE / 100}
        required defaultValue={rate ? rate.paise / 100 : undefined} /></label>
      <label className="field">Billing unit<Select name="unit" defaultValue={rate?.unit ?? 'sqft'} disabled={!!rate}>
        {units.map(unit => <option key={unit} value={unit}>{unitLabels[unit]}</option>)}
      </Select></label>
    </div>
    {rate && <label className="checkbox-field"><input type="checkbox" name="retroactive" /><span>Apply to existing work in every project
      <span className="muted-text block">Affected items return to pending verification. Leave this clear to use the new rate on future measurements.</span></span></label>}
  </FormDialog>
}

export function PaymentDialog({projectId, contractorId, payment, close, notify}: Common & {projectId: string; contractorId: string; payment?: Payment}) {
  const submission = useSubmission()
  return <FormDialog title={payment ? 'Edit payment' : 'Record payment'} close={close} submission={submission} label="Save payment" submit={async data => {
    const paise = fromRupees(Number(valueOf(data, 'amount')))
    if (!Number.isSafeInteger(paise) || paise < 1 || paise > MAX_PAISE) throw new Error('Enter a positive payment amount.')
    const date = valueOf(data, 'date')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Enter a valid date.')
    await db.transaction('rw', [db.payments, db.contractors], async () => {
      const contractor = await db.contractors.get(contractorId)
      if (contractor?.projectId !== projectId) throw new Error('This contractor is no longer available.')
      await db.payments.put({ id: payment?.id ?? newId(), projectId, contractorId, date, paise, notes: valueOf(data, 'notes') })
    })
    close()
    notify('Payment saved.')
  }}>
    <label className="field">Amount paid (₹)<Input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01"
      max={MAX_PAISE / 100} required defaultValue={payment ? payment.paise / 100 : undefined} /></label>
    <label className="field">Date<Input name="date" type="date" required defaultValue={payment?.date ?? today()} /></label>
    <label className="field">Reference or note<Input name="notes" maxLength={240} defaultValue={payment?.notes} placeholder="e.g. UPI advance" /></label>
  </FormDialog>
}

function waitForFile(file: File) {
  return typeof navigator.canShare === 'function' && navigator.canShare({files: [file]})
}

function FileActions({file}: {file: File}) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    const location = URL.createObjectURL(file)
    setUrl(location)
    return () => URL.revokeObjectURL(location)
  }, [file])
  return <div className="stack">
    <div className="button-group">
      {url && <a className={buttonVariants()} href={url} download={file.name}><Download size={18} /> Download</a>}
      {waitForFile(file) && <Button variant="secondary" onClick={() => {
        setError('')
        void navigator.share({files: [file]}).catch(error => {
          if (error?.name !== 'AbortError') setError(message(error))
        })
      }}><Share2 size={17} /> Share</Button>}
    </div>
    {!!error && <p className="error" role="alert">{error}</p>}
  </div>
}

export function BillDialog({bill, close}: {bill: Omit<Bill, 'verifiedOnly'>; close: () => void}) {
  const [verifiedOnly, setVerifiedOnly] = useState(true)
  const [file, setFile] = useState<File>()
  const submission = useSubmission()
  const items = verifiedOnly ? bill.items.filter(item => item.verifiedAt) : bill.items
  const { billed, paid, balance } = ledgerTotals(items, bill.payments)
  return <Dialog title="Export contractor bill" close={() => { if (!submission.busy) close() }}>
    <div className="dialog-body stack">
      <label className="checkbox-field"><input type="checkbox" checked={verifiedOnly} disabled={submission.busy}
        onChange={event => { setVerifiedOnly(event.target.checked); setFile(undefined) }} /> Verified items only</label>
      <dl className="bill-summary">
        <div><dt>Work items</dt><dd>{items.length} of {bill.items.length}</dd></div>
        <div><dt>Work cost</dt><dd>{money(billed)}</dd></div>
        <div><dt>Payments received</dt><dd>{money(paid)}</dd></div>
        <div><dt>{balance < 0 ? 'Credit balance' : 'Balance due'}</dt><dd>{money(Math.abs(balance))}</dd></div>
      </dl>
      {file ? <FileActions key={file.name} file={file} /> : <Button disabled={!items.length || submission.busy} onClick={() => void submission.run(async () => {
        const {createBill} = await import('../pdf.ts')
        const blob = await createBill({...bill, items, verifiedOnly})
        setFile(new File([blob], fileName(`${bill.project}-${bill.contractor}-${bill.date}`, 'pdf'), {type: 'application/pdf'}))
      })}><FileText size={18} /> {submission.busy ? 'Preparing PDF…' : 'Prepare PDF'}</Button>}
      {!items.length && <p className="muted-text">Verify work items or include pending items to export the bill.</p>}
      {!!submission.error && <p className="error" role="alert">{submission.error}</p>}
    </div>
  </Dialog>
}

export function BackupPanel({notify}: Pick<Common, 'notify'>) {
  const [file, setFile] = useState<File>()
  const [restore, setRestore] = useState<Records>()
  const [confirming, setConfirming] = useState(false)
  const submission = useSubmission()
  const input = useRef<HTMLInputElement>(null)
  return <section className="panel settings-panel">
    <h2>Backup and restore</h2>
    <p>Save a ZIP with your projects, measurements, photos, rates, and payments. Restore it from Files to move your work to another device.</p>
    <div className="button-group">
      <Button variant="secondary" disabled={submission.busy || confirming} onClick={() => void submission.run(async () => {
        setFile(undefined)
        const blob = await createBackup(await db.snapshot())
        setFile(new File([blob], `WorkMeasure-backup-${today()}.zip`, {type: 'application/zip'}))
      })}><Download size={18} /> Prepare backup</Button>
      <Button variant="secondary" disabled={submission.busy || confirming} onClick={() => input.current?.click()}><Upload size={18} /> Choose backup</Button>
    </div>
    <input ref={input} type="file" accept=".zip,application/zip" hidden onChange={event => {
      const choice = event.target.files?.[0]
      event.target.value = ''
      if (!choice) return
      void submission.run(async () => {
        setRestore(await readBackup(choice))
        setConfirming(true)
      })
    }} />
    {submission.busy && !confirming && <p role="status">Preparing files…</p>}
    {file && <FileActions file={file} />}
    {!!submission.error && !confirming && <p className="error" role="alert">{submission.error}</p>}
    {confirming && restore && <Dialog title="Replace workspace?" close={() => { if (!submission.busy) {setConfirming(false); setRestore(undefined)} }}>
      <div className="dialog-body stack">
        <p>This replaces the work currently on this device with {restore.projects.length} projects, {restore.items.length} items, and {restore.photos.length} photos from the backup.</p>
        {!!submission.error && <p className="error" role="alert">{submission.error}</p>}
      </div>
      <footer className="dialog-foot end"><Button variant="secondary" disabled={submission.busy} onClick={() => {setConfirming(false); setRestore(undefined)}}>Cancel</Button>
        <Button variant="danger" disabled={submission.busy} onClick={() => void submission.run(async () => {
          await db.replaceAll(restore)
          setConfirming(false)
          setRestore(undefined)
          notify('Workspace restored.')
        })}>{submission.busy ? 'Restoring…' : 'Replace workspace'}</Button></footer>
    </Dialog>}
  </section>
}
