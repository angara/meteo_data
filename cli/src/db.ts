import { SQL } from "bun"
import { readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { Failure, requireArg } from "./args"

function password(keys: string[]) {
  if (process.env.PGPASSWORD) return process.env.PGPASSWORD
  const path = process.env.PGPASSFILE || homedir() + "/.pgpass"
  const stat = statSync(path, { throwIfNoEntry: false })
  if (!stat) return ""
  requireArg(stat.isFile() && !(stat.mode & 0o077), "The password file must have mode 0600")
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue
    const parts = [""]
    for (let i = 0; i < line.length; i++) {
      if (line[i] === ":" && parts.length < 5) parts.push("")
      else parts[parts.length - 1] += line[i] === "\\" ? (line[++i] ?? "") : line[i]
    }
    if (parts.length === 5 && keys.every((key, i) => parts[i] === "*" || parts[i] === key))
      return parts[4]
  }
  return ""
}

export function connect() {
  const { PGHOST: host, PGPORT: port, PGUSER: user, PGDATABASE: database } = process.env
  requireArg(
    host && user && database && port && /^\d+$/.test(port) && +port > 0 && +port <= 65535,
    "Set PGHOST, PGPORT, PGUSER and PGDATABASE",
  )
  return new SQL({
    adapter: "postgres",
    hostname: host,
    port: +port,
    username: user,
    database,
    password: password([host, port, database, user]),
    max: 1,
    connectionTimeout: 5,
  })
}

export type Row = Record<string, any>
export type Query = (sql: string, params?: unknown[]) => Promise<Row[]>
export function found(row?: Row): Row {
  if (!row) throw new Failure(3, "Record not found")
  return row
}
export function conflict(message: string): never {
  throw new Failure(4, message)
}
