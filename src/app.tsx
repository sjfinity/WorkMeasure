import { Archive, ArrowDownToLine, BookOpen, Check, ChevronRight, CircleCheck, ClipboardList, Cloud, CloudOff, CreditCard, FolderOpen, LogIn, Pencil, Plus, Ruler, Search, Settings, Tag, Trash2, Wifi, WifiOff } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Component, useCallback, useEffect, useState, type ReactNode } from 'react'
import { db } from './db.ts'
import { message } from './files.ts'
import { calculate, dimensions, itemTotal, ledgerTotals, measure, money, newCharge, newId, shapeUnits, today, unitLabels, type Item, type Payment, type Photo, type Project, type Rate, type Records } from './model.ts'
import { useDriveSync } from './use-drive-sync.ts'
import { ItemEditor } from './components/item-editor.tsx'
import { PhotoThumb } from './components/photo.tsx'
import { AddNameDialog, BackupPanel, BillDialog, PaymentDialog, ProjectDialog, RateDialog, RenameDialog } from './components/workspace-dialogs.tsx'
import { DrivePanel } from './components/drive-panel.tsx'
import { Button } from './components/ui/button.tsx'
import { Dialog } from './components/ui/dialog.tsx'
import { Input, Select } from './components/ui/field.tsx'

const tabs = [
  {id: 'measurements', label: 'Work items', icon: ClipboardList},
  {id: 'rates', label: 'Rate card', icon: Tag},
  {id: 'payments', label: 'Payments', icon: CreditCard},
  {id: 'settings', label: 'Settings', icon: Settings},
] as const
type Tab = typeof tabs[number]['id']
type Modal = {kind: 'project' | 'contractor' | 'room' | 'bill'}
  | {kind: 'rate'; rate?: Rate}
  | {kind: 'payment'; payment?: Payment}
  | {kind: 'rename'; record: Project; entity: 'project' | 'room' | 'contractor'}
  | {kind: 'item'; item: Item; photos: Photo[]; existing: boolean}
  | {kind: 'detail'; id: string}
  | {kind: 'deleteItem' | 'deletePayment'; id: string; title: string}
type Visit = { projectId: string; contractorId: string }
type StatusFilter = '' | 'verified' | 'pending'

function readVisit(): Visit {
  try {
    const saved = JSON.parse(localStorage.getItem('workmeasure-visit') ?? 'null')
    if (typeof saved?.projectId === 'string' && typeof saved?.contractorId === 'string') return saved
  } catch {
    // Selection is optional when local storage is unavailable.
  }
  return { projectId: '', contractorId: '' }
}

function EmptyState({icon, title, text, children}: {icon: ReactNode; title: string; text: string; children?: ReactNode}) {
  return <div className="empty-state">
    <div className="empty-icon">{icon}</div>
    <h2>{title}</h2><p>{text}</p>
    {children}
  </div>
}

function Stat({label, value, detail, emphasis = false}: {label: string; value: string; detail?: string; emphasis?: boolean}) {
  return <div className={emphasis ? 'stat stat-emphasis' : 'stat'}>
    <span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}
  </div>
}

function StatusMark({verified}: {verified: boolean}) {
  return <span className={verified ? 'status status-verified' : 'status'}>{verified && <Check size={14} />}{verified ? 'Verified' : 'Pending'}</span>
}

function ProjectSelectors({value, setVisit, records, projectId, contractorId, open}: {
  value: Visit; setVisit: (value: Visit) => void; records: Records; projectId: string; contractorId: string; open: (value: Modal) => void
}) {
  const contractors = records.contractors.filter(contractor => contractor.projectId === projectId)
  return <div className="project-controls">
    <div className="control-group">
      <label className="field">Project<Select aria-label="Current project" value={projectId}
        onChange={event => setVisit({projectId: event.target.value, contractorId: ''})}>
        {records.projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
      </Select></label>
      <Button variant="secondary" size="icon" aria-label="New project" onClick={() => open({kind: 'project'})}><Plus size={20} /></Button>
    </div>
    <div className="control-group">
      <label className="field">Contractor<Select aria-label="Current contractor" value={contractorId}
        onChange={event => setVisit({...value, projectId, contractorId: event.target.value})}>
        {contractors.map(contractor => <option key={contractor.id} value={contractor.id}>{contractor.name}</option>)}
      </Select></label>
      <Button variant="secondary" size="icon" aria-label="Add contractor" onClick={() => open({kind: 'contractor'})}><Plus size={20} /></Button>
    </div>
  </div>
}

function ItemDetails({item, photos, close, edit, remove, duplicate, verify}: {
  item: Item; photos: Photo[]; close: () => void; edit: () => void; remove: () => void; duplicate: () => void; verify: () => Promise<void>
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <Dialog title={item.title} close={close} wide>
    <div className="dialog-body stack">
      <div className="row-between"><StatusMark verified={!!item.verifiedAt} /><strong className="item-detail-total">{money(itemTotal(item))}</strong></div>
      {!!photos.length && <div className="detail-photos">{photos.map((photo, index) => <PhotoThumb key={photo.id} photo={photo} alt={`Work photo ${index + 1}`} />)}</div>}
      {item.charges.map(charge => {
        const result = calculate(charge)
        return <div className="charge detail-charge" key={charge.id}>
          <div className="row-between"><h3>{charge.rateName}</h3><strong>{money(result.paise)}</strong></div>
          <p>{dimensions(charge)} · Qty {charge.quantity}</p>
          <p>{measure(result.billable)} {unitLabels[shapeUnits[charge.shape]]} × {money(charge.ratePaise)}</p>
          {charge.deductions.map((deduction, index) => <p key={index}>Less {deduction.label || 'deduction'} · {measure(deduction.value)}{deduction.mode === 'percent' ? '%' : ` ${unitLabels[shapeUnits[charge.shape]]}`} per piece</p>)}
        </div>
      })}
      {item.notes && <p className="item-notes">{item.notes}</p>}
      {!!error && <p role="alert" className="error">{error}</p>}
    </div>
    <footer className="dialog-foot detail-actions">
      <Button variant="ghost" size="icon" aria-label="Delete item" onClick={remove}><Trash2 size={18} /></Button>
      <div className="button-group">
        <Button variant="secondary" onClick={duplicate}>Duplicate</Button>
        <Button variant="secondary" onClick={edit}><Pencil size={16} /> Edit</Button>
        <Button disabled={busy} onClick={async () => {
          setBusy(true)
          setError('')
          try { await verify() } catch (error) { setError(message(error)) } finally { setBusy(false) }
        }}><CircleCheck size={17} /> {item.verifiedAt ? 'Mark pending' : 'Verify item'}</Button>
      </div>
    </footer>
  </Dialog>
}

export class AppErrorBoundary extends Component<{children: ReactNode}, {error: unknown}> {
  state = {error: null}
  static getDerivedStateFromError(error: unknown) { return {error} }
  render() {
    if (!this.state.error) return this.props.children
    return <main className="fatal panel"><h1>Workspace unavailable</h1><p>{message(this.state.error)}</p><Button onClick={() => location.reload()}>Reload</Button></main>
  }
}

export function App() {
  const records = useLiveQuery(() => db.snapshot())
  const [visit, setVisit] = useState(readVisit)
  const [tab, setTab] = useState<Tab>('measurements')
  const [modal, setModal] = useState<Modal>()
  const [query, setQuery] = useState('')
  const [roomFilter, setRoomFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('')
  const [status, setStatus] = useState('')
  const [online, setOnline] = useState(() => navigator.onLine)
  const [offlineReady, setOfflineReady] = useState(() => !!navigator.serviceWorker?.controller)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [last, setLast] = useState<{rateId: string; roomId: string}>()
  const notify = useCallback((text: string) => setStatus(text), [])
  const drive = useDriveSync(records, online, notify)

  useEffect(() => {
    try { localStorage.setItem('workmeasure-visit', JSON.stringify(visit)) } catch { /* Optional preference. */ }
  }, [visit])
  useEffect(() => { setRoomFilter('') }, [visit.projectId, visit.contractorId])
  useEffect(() => {
    const updateConnection = () => setOnline(navigator.onLine)
    const updateOffline = () => setOfflineReady(!!navigator.serviceWorker?.controller)
    window.addEventListener('online', updateConnection)
    window.addEventListener('offline', updateConnection)
    navigator.serviceWorker?.addEventListener('controllerchange', updateOffline)
    return () => {
      window.removeEventListener('online', updateConnection)
      window.removeEventListener('offline', updateConnection)
      navigator.serviceWorker?.removeEventListener('controllerchange', updateOffline)
    }
  }, [])
  useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => setStatus(''), 4200)
    return () => window.clearTimeout(timer)
  }, [status])

  if (!records) return <main className="fatal" aria-busy="true"><div className="brand-icon"><Ruler size={22} /></div><h1>WorkMeasure</h1><p role="status">Opening workspace…</p></main>
  const project = records.projects.find(row => row.id === visit.projectId) ?? records.projects[0]
  const contractors = records.contractors.filter(contractor => contractor.projectId === project?.id)
  const contractor = contractors.find(row => row.id === visit.contractorId) ?? contractors[0]
  const rooms = records.rooms.filter(room => room.projectId === project?.id)
  const items = records.items.filter(row => row.projectId === project?.id && row.contractorId === contractor?.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  const payments = records.payments.filter(row => row.projectId === project?.id && row.contractorId === contractor?.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  const { billed, paid, balance } = ledgerTotals(items, payments)
  const pending = items.filter(item => !item.verifiedAt).length
  const roomNames = new Map(rooms.map(room => [room.id, room.name]))
  const filtered = items.filter(item => {
    const haystack = [item.title, roomNames.get(item.roomId), ...item.charges.map(charge => charge.rateName)].join(' ').toLowerCase()
    return (!roomFilter || roomFilter === item.roomId) &&
      (!statusFilter || !!item.verifiedAt === (statusFilter === 'verified')) && haystack.includes(query.trim().toLowerCase())
  })
  const photos = new Map<string, Photo[]>()
  for (const photo of records.photos) {
    const group = photos.get(photo.itemId) ?? []
    group.push(photo)
    photos.set(photo.itemId, group)
  }
  const close = () => setModal(undefined)
  const common = {close, notify}
  const scope = project && contractor ? {projectId: project.id, contractorId: contractor.id} : undefined
  const changeTab = (tab: Tab) => {setTab(tab); window.scrollTo(0, 0)}
  function draft(nextScope: Visit, remembered = last): Item {
    return {
      ...nextScope, id: newId(),
      roomId: rooms.find(row => row.id === remembered?.roomId)?.id ?? rooms[0]?.id ?? '',
      title: '', notes: '',
      charges: [newCharge(records?.rates.find(row => row.id === remembered?.rateId) ?? records?.rates[0])],
      verifiedAt: null, createdAt: new Date().toISOString(),
    }
  }
  function startItem() {
    if (!project) setModal({kind: 'project'})
    else if (!contractor) setModal({kind: 'contractor'})
    else if (!rooms.length) setModal({kind: 'room'})
    else if (!records?.rates.length) setModal({kind: 'rate'})
    else setModal({kind: 'item', item: draft({projectId: project.id, contractorId: contractor.id}), photos: [], existing: false})
  }
  function deletePrompt(kind: 'deleteItem' | 'deletePayment', id: string, title: string) {
    setDeleteError('')
    setModal({kind, id, title})
  }

  return <>
    <header className="app-header">
      <div className="header-inner">
        <button className="brand" onClick={() => changeTab('measurements')} type="button">
          <span className="brand-icon"><Ruler size={23} aria-hidden="true" /></span><span>WorkMeasure</span>
        </button>
        <nav className="desktop-nav" aria-label="Workspace">{tabs.map(({id, label, icon: Icon}) =>
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} className={tab === id ? 'nav-active' : ''}
            onClick={() => changeTab(id)}><Icon size={17} />{label}</button>)}</nav>
        {drive.session ? (
          <button type="button" className="storage-status" onClick={() => changeTab('settings')}>
            {online ? <Cloud size={16} /> : <CloudOff size={16} />}
            <span>{drive.syncState === 'syncing' ? 'Syncing…' : drive.syncState === 'pending' ? 'Pending sync' : drive.syncState === 'error' ? 'Sync error' : 'Drive synced'}</span>
          </button>
        ) : drive.clientId && online ? (
          <Button size="small" variant="secondary" disabled={!!drive.busy} onClick={() => void drive.signIn()}>
            <LogIn size={15} /> {drive.busy || 'Sign in with Google'}
          </Button>
        ) : (
          <span className="storage-status">{online ? <Wifi size={16} /> : <WifiOff size={16} />}<span>{offlineReady ? 'Offline ready' : 'On-device storage'}</span></span>
        )}
      </div>
    </header>
    <main className="main-shell" id="main">
      {(tab === 'measurements' || tab === 'payments') && <>
        <div className="section-heading">
          <div><h1>{tab === 'measurements' ? 'Work items' : 'Payments'}</h1>
            <p>{tab === 'measurements' ? 'Capture measurements and reconcile contractor bills.' : 'Track contractor payments and outstanding balances.'}</p></div>
          <div className="button-group">
            {tab === 'measurements' && !!items.length && <Button variant="secondary" onClick={() => setModal({kind: 'bill'})}><ArrowDownToLine size={18} /> Export bill</Button>}
            {tab === 'measurements' ? <Button onClick={startItem}><Plus size={20} /> {project ? 'Add item' : 'New project'}</Button> :
              <Button onClick={() => setModal({kind: !project ? 'project' : contractor ? 'payment' : 'contractor'})}><Plus size={20} /> {project ? 'Record payment' : 'New project'}</Button>}
          </div>
        </div>
        {project ? <>
          <ProjectSelectors value={visit} setVisit={setVisit} records={records} projectId={project.id} contractorId={contractor?.id ?? ''} open={setModal} />
          <div className="stats-grid">
            <Stat label="Work total" value={money(billed)} detail={`${items.length} ${items.length === 1 ? 'item' : 'items'} · ${pending} pending`} />
            <Stat label="Payments" value={money(paid)} detail={`${payments.length} recorded`} />
            <Stat label={balance < 0 ? 'Credit balance' : 'Balance due'} value={money(Math.abs(balance))} emphasis />
          </div>
        </> : <section className="panel">
          <EmptyState icon={<FolderOpen size={29} />} title="Create your first project"
            text="Group work items by project, contractor and room. Start with the job you’re measuring today.">
            <Button onClick={() => setModal({kind: 'project'})}><Plus size={20} /> New project</Button>
          </EmptyState>
        </section>}
      </>}

      {tab === 'measurements' && project && <section className="panel ledger">
        <div className="ledger-head">
          <h2>Measurements <span className="counter">{items.length}</span></h2>
          <Button variant="ghost" size="small" onClick={() => setModal({kind: 'room'})}><Plus size={17} /> Add room</Button>
        </div>
        {!!items.length && <div className="filters">
          <label className="search"><Search size={18} /><span className="sr-only">Search measurements</span>
            <Input type="search" value={query} placeholder="Search items…" onChange={event => setQuery(event.target.value)} /></label>
          <Select aria-label="Filter by room" value={roomFilter} onChange={event => setRoomFilter(event.target.value)}>
            <option value="">All rooms</option>{rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
          </Select>
          <Select aria-label="Filter by verification" value={statusFilter} onChange={event => setStatusFilter(event.target.value as StatusFilter)}>
            <option value="">All statuses</option><option value="pending">Pending</option><option value="verified">Verified</option>
          </Select>
        </div>}
        {!items.length ? <EmptyState icon={<Ruler size={29} />} title="No measurements yet"
          text="Add a photo and dimensions. WorkMeasure calculates the charge from the rate you choose.">
          <Button onClick={startItem}><Plus size={20} /> Add first item</Button>
        </EmptyState> : !filtered.length ? <EmptyState icon={<Search size={26} />} title="No matching items" text="Try clearing the search or filters." /> :
          <ul className="entry-list">
            {filtered.map(item => {
              const photo = photos.get(item.id)?.[0]
              return <li key={item.id}><button type="button" className="entry-row" onClick={() => setModal({kind: 'detail', id: item.id})}>
                <span className="entry-thumb">{photo ? <PhotoThumb photo={photo} alt="" /> : <Ruler size={23} />}</span>
                <span className="entry-copy"><strong>{item.title}</strong>
                  <span>{roomNames.get(item.roomId)} · {item.charges.map(charge => charge.rateName).join(', ')}</span></span>
                <span className="entry-price"><strong>{money(itemTotal(item))}</strong><StatusMark verified={!!item.verifiedAt} /></span>
                <ChevronRight size={19} className="entry-arrow" />
              </button></li>
            })}
          </ul>}
      </section>}

      {tab === 'rates' && <>
        <div className="section-heading"><div><h1>Rate card</h1><p>Set unit prices for this workspace.</p></div>
          <Button onClick={() => setModal({kind: 'rate'})}><Plus size={20} /> New rate</Button></div>
        <section className="panel ledger" aria-label="Available rates">
          <ul className="entry-list">{records.rates.map(rate => <li key={rate.id}>
            <button className="entry-row" type="button" onClick={() => setModal({kind: 'rate', rate})}>
              <span className="entry-thumb"><Tag size={21} /></span><span className="entry-copy"><strong>{rate.name}</strong>
                <span>Per {unitLabels[rate.unit]}</span></span><strong>{money(rate.paise)}</strong><Pencil className="entry-arrow" size={17} />
            </button>
          </li>)}</ul>
          {!records.rates.length && <EmptyState icon={<Tag size={28} />} title="No rates yet" text="Add a rate to price measured work." />}
        </section>
      </>}

      {tab === 'payments' && project && <section className="panel ledger">
        <div className="ledger-head"><h2>Payment history <span className="counter">{payments.length}</span></h2></div>
        {!payments.length ? <EmptyState icon={<CreditCard size={28} />} title="No payments yet" text="Record advances and payments for the selected contractor." /> :
          <ul className="entry-list">{[...payments].reverse().map(payment => <li className="payment-row" key={payment.id}>
            <button type="button" className="entry-row" onClick={() => setModal({kind: 'payment', payment})}>
              <span className="entry-thumb"><CreditCard size={21} /></span>
              <span className="entry-copy"><strong>{payment.date}</strong>{payment.notes && <span>{payment.notes}</span>}</span>
              <strong>{money(payment.paise)}</strong><Pencil className="entry-arrow" size={17} />
            </button>
            <Button variant="ghost" size="icon" aria-label={`Delete payment of ${money(payment.paise)} on ${payment.date}`}
              onClick={() => deletePrompt('deletePayment', payment.id, `${money(payment.paise)} payment`)}><Trash2 size={17} /></Button>
          </li>)}</ul>}
      </section>}

      {tab === 'settings' && <>
        <div className="section-heading"><div><h1>Settings</h1><p>Install WorkMeasure and manage your on-device records.</p></div></div>
        <div className="settings-grid">
          {project && <section className="panel settings-panel workspace-panel">
            <h2>Project details</h2>
            <ProjectSelectors value={visit} setVisit={setVisit} records={records} projectId={project.id} contractorId={contractor?.id ?? ''} open={setModal} />
            <div className="button-group">
              <Button variant="secondary" size="small" onClick={() => setModal({kind: 'rename', entity: 'project', record: project})}><Pencil size={16} /> Rename project</Button>
              {contractor && <Button variant="secondary" size="small" onClick={() => setModal({kind: 'rename', entity: 'contractor', record: contractor})}><Pencil size={16} /> Rename contractor</Button>}
            </div>
            <div className="row-between"><h3>Rooms</h3><Button size="small" variant="ghost" onClick={() => setModal({kind: 'room'})}><Plus size={16} /> Add room</Button></div>
            <ul className="room-list">{rooms.map(room => <li key={room.id}>
              <span>{room.name}</span><Button size="icon" variant="ghost" aria-label={`Rename ${room.name}`}
                onClick={() => setModal({kind: 'rename', entity: 'room', record: room})}><Pencil size={16} /></Button>
            </li>)}</ul>
          </section>}
          <DrivePanel online={online} drive={drive} notify={notify} />
          <BackupPanel notify={notify} />
          <section className="panel settings-panel">
            <span className="entry-thumb"><BookOpen size={22} /></span>
            <h2>Install on iPhone</h2>
            <p>Open this page in Safari. Tap Share, choose Add to Home Screen, turn on Open as Web App if it appears, then tap Add.</p>
            <p>Open the Home Screen app once while online. Keep a recent ZIP in Files so you can recover your work if website data is cleared.</p>
          </section>
        </div>
      </>}
    </main>
    <nav className="bottom-nav" aria-label="Workspace">{tabs.map(({id, label, icon: Icon}) =>
      <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} className={tab === id ? 'nav-active' : ''}
        onClick={() => changeTab(id)}><Icon size={20} />{label}</button>)}</nav>
    <div className="toast-slot" role="status" aria-live="polite">{status && <span className="toast"><Check size={18} />{status}</span>}</div>

    {modal?.kind === 'project' && <ProjectDialog {...common} select={(projectId, contractorId) => setVisit({projectId, contractorId})} />}
    {(modal?.kind === 'contractor' || modal?.kind === 'room') && project && <AddNameDialog
      {...common} kind={modal.kind} projectId={project.id} onSaved={id => {
        if (modal.kind === 'contractor') setVisit({projectId: project.id, contractorId: id})
        if (modal.kind === 'room') setLast({rateId: last?.rateId ?? '', roomId: id})
      }} />}
    {modal?.kind === 'rename' && project && <RenameDialog {...common} kind={modal.entity} record={modal.record} projectId={project.id} />}
    {modal?.kind === 'rate' && <RateDialog {...common} rate={modal.rate} />}
    {modal?.kind === 'payment' && scope && <PaymentDialog {...common} {...scope} payment={modal.payment} />}
    {modal?.kind === 'bill' && project && contractor && <BillDialog close={close} bill={{
      project: project.name, contractor: contractor.name, date: today(), items, rooms, photos: records.photos, payments,
    }} />}
    {modal?.kind === 'item' && <ItemEditor key={modal.item.id} item={modal.item} photos={modal.photos} existing={modal.existing}
      close={close} rates={records.rates} rooms={rooms} contractors={contractors} save={async (item, photos, next) => {
        await db.saveItem(item, photos)
        const remember = { roomId: item.roomId, rateId: item.charges[0].rateId }
        setLast(remember)
        setVisit({ projectId: item.projectId, contractorId: item.contractorId })
        if (next) setModal({kind: 'item', item: draft({projectId: item.projectId, contractorId: item.contractorId}, remember), photos: [], existing: false})
        else close()
        notify('Work item saved.')
      }} />}
    {modal?.kind === 'detail' && (() => {
      const item = items.find(item => item.id === modal.id)
      if (!item) return null
      const itemPhotos = photos.get(item.id) ?? []
      return <ItemDetails item={item} photos={itemPhotos} close={close}
        edit={() => setModal({kind: 'item', item, photos: itemPhotos, existing: true})}
        duplicate={() => {
          const id = newId()
          const charges = item.charges.map(line => {
            const current = records.rates.find(rate => rate.id === line.rateId)
            return {...line, id: newId(), rateName: current?.name ?? line.rateName, ratePaise: current?.paise ?? line.ratePaise}
          })
          setModal({kind: 'item', existing: false, photos: itemPhotos.map(photo => ({...photo, id: newId(), itemId: id})),
            item: {...item, id, charges, verifiedAt: null, createdAt: new Date().toISOString()}})
        }}
        remove={() => deletePrompt('deleteItem', item.id, item.title)}
        verify={async () => {
          await db.items.where('id').equals(item.id).modify(row => { row.verifiedAt = row.verifiedAt ? null : new Date().toISOString() })
          notify(item.verifiedAt ? 'Item marked pending.' : 'Item verified.')
        }} />
    })()}
    {(modal?.kind === 'deleteItem' || modal?.kind === 'deletePayment') && <Dialog title={modal.kind === 'deleteItem' ? 'Delete work item?' : 'Delete payment?'}
      close={() => { if (!deleteBusy) close() }}>
      <div className="dialog-body stack"><p>Delete {modal.title} from this workspace?</p>{!!deleteError && <p role="alert" className="error">{deleteError}</p>}</div>
      <footer className="dialog-foot end"><Button variant="secondary" disabled={deleteBusy} onClick={close}>Cancel</Button>
        <Button variant="danger" disabled={deleteBusy} onClick={async () => {
          setDeleteBusy(true)
          try {
            if (modal.kind === 'deleteItem') await db.dropItem(modal.id)
            else await db.payments.delete(modal.id)
            close()
            notify(modal.kind === 'deleteItem' ? 'Item deleted.' : 'Payment deleted.')
          } catch (error) { setDeleteError(message(error)) } finally { setDeleteBusy(false) }
        }}>Delete</Button></footer>
    </Dialog>}
    <footer className="app-footer"><Archive size={15} /> {drive.session ? `Auto-saving to Google Drive (${drive.session.user.email}).` : 'Work and photos stay on this device until you sign in with Google.'}</footer>
  </>
}
