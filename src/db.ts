import { Dexie, type Table } from 'dexie'
import { chargeError, rateDefaults, rateRevision, shapeUnits, type Contractor, type Item, type Payment, type Photo, type Project, type Rate, type Records, type Room } from './model.ts'

type IndexedItem = Item & { rateIds: string[] }

export class WorkDatabase extends Dexie {
  projects!: Table<Project, string>
  contractors!: Table<Contractor, string>
  rooms!: Table<Room, string>
  rates!: Table<Rate, string>
  items!: Table<IndexedItem, string>
  photos!: Table<Photo, string>
  payments!: Table<Payment, string>

  constructor(name = 'workmeasure') {
    super(name)
    this.version(1).stores({
      projects: '&id',
      contractors: '&id, projectId',
      rooms: '&id, projectId',
      rates: '&id',
      items: '&id, projectId, contractorId, roomId, *rateIds',
      photos: '&id, itemId',
      payments: '&id, projectId, contractorId',
    })
    this.on('populate', () => this.rates.bulkAdd(rateDefaults))
  }

  async snapshot(): Promise<Records> {
    return this.transaction('r', this.tables, async () => {
      const [projects, contractors, rooms, rates, items, photos, payments] = await Promise.all([
        this.projects.toArray(), this.contractors.toArray(), this.rooms.toArray(),
        this.rates.toArray(), this.items.toArray(), this.photos.toArray(), this.payments.toArray(),
      ])
      return { projects, contractors, rooms, rates, items, photos, payments }
    })
  }

  async saveItem(item: Item, photos: Photo[]) {
    await this.transaction('rw', [this.items, this.photos, this.rates, this.projects, this.contractors, this.rooms], async () => {
      const [project, contractor, room, existing, rates] = await Promise.all([
        this.projects.get(item.projectId), this.contractors.get(item.contractorId),
        this.rooms.get(item.roomId), this.items.get(item.id),
        this.rates.bulkGet(item.charges.map(charge => charge.rateId)),
      ])
      if (!project || contractor?.projectId !== project.id || room?.projectId !== project.id) {
        throw new Error('This project, contractor or room changed. Choose them again.')
      }
      const charges = item.charges.map((charge, index) => {
        const rate = rates[index]
        if (rate?.unit !== shapeUnits[charge.shape]) throw new Error('The chosen rate is unavailable for this measurement.')
        const saved = existing?.charges.find(old => old.id === charge.id && old.rateId === charge.rateId)
        const {rateName, ratePaise} = saved ?? {rateName: rate.name, ratePaise: rate.paise}
        const updated = {...charge, rateName, ratePaise}
        const error = chargeError(updated)
        if (error) throw new Error(error)
        return updated
      })
      await this.items.put({ ...item, charges, verifiedAt: null, rateIds: [...new Set(charges.map(charge => charge.rateId))] })
      await this.photos.where('itemId').equals(item.id).delete()
      if (photos.length) await this.photos.bulkAdd(photos)
    })
  }

  async dropItem(id: string) {
    await this.transaction('rw', [this.items, this.photos], async () => {
      await this.photos.where('itemId').equals(id).delete()
      await this.items.delete(id)
    })
  }

  async saveRate(rate: Rate, applyToExisting: boolean) {
    return this.transaction('rw', [this.rates, this.items], async () => {
      const old = await this.rates.get(rate.id)
      if (old && old.unit !== rate.unit) throw new Error('Create a new rate to use a different unit.')
      let count = 0
      if (old && applyToExisting) {
        const items = await this.items.where('rateIds').equals(rate.id).toArray()
        for (const item of items) {
          const revised = rateRevision(item, rate)
          if (item === revised) continue
          const error = revised.charges.map(chargeError).find(Boolean)
          if (error) throw new Error(`${item.title}: ${error}`)
          await this.items.put({ ...item, ...revised })
          count += 1
        }
      }
      await this.rates.put(rate)
      return count
    })
  }

  async replaceAll(records: Records) {
    await this.transaction('rw', this.tables, async () => {
      for (const table of this.tables) await table.clear()
      await this.projects.bulkAdd(records.projects)
      await this.contractors.bulkAdd(records.contractors)
      await this.rooms.bulkAdd(records.rooms)
      await this.rates.bulkAdd(records.rates)
      await this.items.bulkAdd(records.items.map(item => ({ ...item, rateIds: [...new Set(item.charges.map(charge => charge.rateId))] })))
      await this.photos.bulkAdd(records.photos)
      await this.payments.bulkAdd(records.payments)
    })
  }
}

export const db = new WorkDatabase()
