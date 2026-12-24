import { parse, help, Failure, requireArg } from "./args"
import { connect, type Query, type Row } from "./db"
import { read } from "./read"
import { station, sensor } from "./write"

function display(v: any): string {
  if (v == null) return "—"
  if (v instanceof Date) return v.toISOString()
  if (Array.isArray(v)) return v.map(display).join(", ") || "—"
  if (typeof v === "object")
    return Object.entries(v)
      .map(([k, x]) => k + "=" + display(x))
      .join(" ")
  return String(v).replace(/\p{Cc}/gu, " ")
}

function print(r: Row) {
  if (r.items) {
    if (!r.items.length) return console.log("No records found")
    const rows = [Object.keys(r.items[0]), ...r.items.map((row: Row) => Object.values(row).map(display))]
    const widths = rows[0].map((_: string, i: number) => Math.max(...rows.map((row) => row[i].length)))
    for (const row of rows)
      console.log(
        row
          .map((v: string, i: number) => v.padEnd(widths[i]))
          .join("  ")
          .trimEnd(),
      )
  } else if (r.item) {
    for (const [k, v] of Object.entries(r.item)) console.log(k.padEnd(14), display(v))
  } else if (r.stations) {
    for (const s of r.stations) {
      console.log(
        display(s.st),
        display(s.title),
        s.closed_at ? "closed" : "open",
        s.publ ? "public" : "private",
      )
      if (s.sensors) console.log("  Sensors", display(s.sensors))
      if (s.source) console.log(" ", s.source, display(s.last_ts), display(s.age_seconds), "s")
      if ("history_ts" in s)
        console.log("  Summary", display(s.summary_ts), "History", display(s.history_ts))
      for (const m of s.values ?? [])
        console.log(" ", display(m.vt), m.fval, display(m.ts), m.age_seconds, "s")
    }
    for (const i of r.issues)
      console.log(display(i.st), i.level === "error" ? "Error" : "Warning", display(i.message))
    console.log("Stations", r.stations.length, "Issues", r.issues.length)
  } else {
    console.log(!r.changed ? "No changes" : r.dryRun ? "Dry run" : "Changes applied")
    for (const x of r.changes) console.log(x.field, display(x.before), "→", display(x.after))
    for (const w of r.warnings) console.log("Warning", w)
  }
}

const argv = Bun.argv.slice(2)
async function main() {
  if (!argv.length || argv.includes("--help")) return console.log(help(argv))
  if (argv.length === 1 && argv[0] === "--version") return console.log("meteo-cli 0.1.0")
  const c = parse(argv)
  let password: string | undefined
  if (c.flags["psw-stdin"]) {
    requireArg(!process.stdin.isTTY, "Pipe the password to stdin")
    password = (await Bun.stdin.text()).replace(/\r?\n$/, "")
    requireArg(password && !/[\r\n]/.test(password) && !password.includes("\0"), "Expected one non-empty line")
  }
  const db = connect()
  try {
    const result: Row = await db.begin(async (tx) => {
      const q: Query = async (sql, params = []) => await tx.unsafe(sql, params)
      if (!c.write || c.dry) await q("set transaction isolation level repeatable read, read only")
      await q("set local search_path = pg_catalog, public")
      await q("set local statement_timeout = '15s'")
      await q("set local time zone 'UTC'")
      if (!c.write) return read(q, c)
      return c.cmd.startsWith("station ") ? station(q, c) : sensor(q, c, password)
    })
    if (c.flags.json) console.log(JSON.stringify(result))
    else print(result)
    if (result.issues?.length)
      process.exitCode = result.issues.some((i: Row) => i.level === "error") ? 6 : 5
  } finally {
    await db.close()
  }
}
try {
  await main()
} catch (err) {
  const code = err instanceof Error && "errno" in err ? err.errno : null
  const failure =
    err instanceof Failure
      ? err
      : code === "23505"
        ? new Failure(4, "Record already exists")
        : new Failure(1, "Could not connect to PostgreSQL or execute the query")
  console.error(
    argv.includes("--json")
      ? JSON.stringify({ error: failure.message, code: failure.status })
      : failure.message,
  )
  process.exitCode = failure.status
}
