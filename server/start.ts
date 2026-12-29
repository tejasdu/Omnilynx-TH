import { buildApp } from './app.ts'
import { openDatabase } from './repository.ts'
import { seed } from './seed.ts'

const db = openDatabase(process.env.DB_PATH ?? 'tickets.sqlite')
seed(db)
const app = buildApp(db)
app.addHook('onClose', async () => db.close())
const address = await app.listen({ host: '127.0.0.1', port: 3100 })
console.log('Inbox API running at', address)
