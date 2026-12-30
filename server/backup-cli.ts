import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { bucket, restore, snapshot, allocationCeiling, rangeSize } from './backup.ts'

const [, , command, source, target, highWater, extra] = process.argv
try {
  if (command === 'snapshot') {
    const data = process.env.DATA_DIR ?? '.data'
    const db = new DatabaseSync(join(data, 'orders.sqlite'), { readOnly: true })
    try {
      console.log(await snapshot(db, join(data, 'backups'), 'manual', await bucket()))
    } finally {
      db.close()
    }
  } else if (command === 'restore' && source && target && !extra) {
    const remote = source.startsWith('sudu/')
    const destination = remote ? await bucket() : undefined
    if (remote && !destination) throw Error('Missing bucket configuration')
    const limit = allocationCeiling()
    if (highWater !== undefined && !/^\d+$/.test(highWater)) throw Error('Invalid sequence')
    await restore(
      source,
      target,
      highWater === undefined ? undefined : Number(highWater),
      destination,
    )
    console.log(
      limit
        ? 'Restore verified. Retire the previous range and set ORDER_ID_CEILING=' +
            (limit + rangeSize) +
            ' before reopening. Verify both workspaces with the original application secret.'
        : 'Restore verified. Check both workspaces and supply the original application secret before reopening.',
    )
  } else {
    console.error(
      'Usage: npm run backup | npm run restore -- <snapshot-path-or-sudu/key> <new-directory> [highest-issued-order-id]',
    )
    process.exitCode = 1
  }
} catch {
  console.error(
    'Recovery command failed. Check configuration, source integrity, schema, order ID and destination. No running database was replaced.',
  )
  process.exitCode = 1
}
