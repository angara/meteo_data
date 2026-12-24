import { type Command } from "./args"
import { type Row, type Query, found, conflict } from "./db"

function result(c: Command, before: Row, after: Row, warnings: string[]) {
  const changes = Object.keys({ ...before, ...after })
    .filter((k) => (before[k] ?? null) !== (after[k] ?? null))
    .map((field) => ({ field, before: before[field] ?? null, after: after[field] ?? null }))
  return { dryRun: c.dry, changed: changes.length > 0, changes, warnings }
}

export async function station(q: Query, c: Command) {
  const {
    cmd,
    flags: f,
    args: [st],
    clear,
    dry,
  } = c
  const warnings: string[] = []
  const add = cmd === "station add"
  if (add && !dry) await q("lock table meteo_stations in share row exclusive mode")
  const [row] = await q(
    `select st_id,st,title,descr,publ,lat,lon,elev,to_char(closed_at,'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as closed_at,
    note->>'link' as link, jsonb_typeof(note) as kind, note ? 'link' as has_link
    from meteo_stations where st=$1${dry ? "" : " for update"}`,
    [st],
  )
  if (add && row) conflict("Station code already in use")
  if (!add) found(row)
  const { kind, has_link, ...before } = row ?? {}
  const next: Row = { ...before }
  if (add) {
    const [{ id }] = await q(
      "select coalesce(max(st_id),0)+1 as id from meteo_stations where st_id>0 and st_id<>999",
    )
    Object.assign(next, { st, st_id: id === 999 ? 1000 : id, publ: false })
  }
  for (const key of ["title", "descr", "link"]) if (key in f) next[key] = f[key]
  for (const key of ["lat", "lon", "elev"]) if (key in f) next[key] = +f[key]
  for (const key of clear) next[key] = null
  if ("public" in f) next.publ = f.public === "true"
  if (cmd === "station close") {
    next.closed_at ??= (await q(`select to_char(now(),'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ts`))[0].ts
    next.publ = false
    if ((await q("select 1 from meteo_sensors where st=$1 limit 1", [st])).length)
      warnings.push("Sensors are still assigned. The station can still receive measurements.")
  }
  if (cmd === "station reopen" && next.closed_at) {
    next.closed_at = null
    next.publ = false
  }
  if (next.closed_at && next.publ) conflict("Cannot publish a closed station")
  const editLink = "link" in f || clear.has("link")
  if (editLink && kind && kind !== "object") conflict("Station note is not a JSON object")
  const out = result(c, before, next, warnings)
  if (clear.has("link") && has_link && before.link === null) {
    out.changes.push({ field: "link", before: "JSON null", after: null })
    out.changed = true
  }
  if (dry || !out.changed) return out
  const values = [
    st,
    next.title,
    next.descr ?? null,
    next.lat,
    next.lon,
    next.elev ?? null,
    next.publ,
    next.link ?? null,
  ]
  if (add) {
    await q(
      `insert into meteo_stations(st,title,descr,lat,lon,elev,publ,note,st_id)
      values ($1,$2,$3,$4,$5,$6,$7,case when $8::text is not null then jsonb_build_object('link',$8::text) end,$9)`,
      [...values, next.st_id],
    )
  } else {
    await q(
      `update meteo_stations set title=$2,descr=$3,lat=$4,lon=$5,elev=$6,publ=$7,
      note=case when not $9::boolean then note when $8::text is null then note - 'link'
        else coalesce(note,'{}'::jsonb) || jsonb_build_object('link',$8::text) end,
      closed_at=$10::timestamptz where st=$1`,
      [...values, editLink, next.closed_at],
    )
  }
  return out
}

export async function sensor(q: Query, c: Command, psw?: string) {
  const {
    cmd,
    flags: f,
    args: [auth, hwid],
    clear,
    dry,
  } = c
  const add = cmd === "sensor add",
    remove = cmd === "sensor remove"
  const warnings: string[] = []
  const [row] = await q(
    `select st, jsonb_typeof(params) as kind, params ? 'psw' as has_psw,
    params->'psw' = to_jsonb($3::text) as same from meteo_sensors
    where auth=$1 and hwid=$2${dry ? "" : " for update"}`,
    [auth, hwid, psw ?? null],
  )
  if (add && row) conflict("Sensor already exists")
  if (!add) found(row)
  const st = f.station ?? row?.st
  if (f.station) {
    const lock = dry ? "" : " for share"
    found((await q("select 1 from meteo_auth where auth=$1" + lock, [auth]))[0])
    const target = found((await q("select closed_at from meteo_stations where st=$1" + lock, [st]))[0])
    if (target.closed_at) conflict("Cannot assign a sensor to a closed station")
  }
  if (row && (remove || st !== row.st)) {
    const [old] = await q(
      "select closed_at from meteo_stations where st=$1" + (dry ? "" : " for update"),
      [row.st],
    )
    if (
      old &&
      !old.closed_at &&
      !(
        await q("select 1 from meteo_sensors where st=$1 and (auth,hwid)<>($2,$3) limit 1", [
          row.st,
          auth,
          hwid,
        ])
      ).length
    )
      warnings.push("The original station will have no sensors left.")
  }
  const out = result(
    c,
    row ? { auth, hwid, st: row.st } : {},
    remove ? {} : { auth, hwid, st },
    warnings,
  )
  if ((psw !== undefined || clear.has("psw")) && row?.kind && row.kind !== "object")
    conflict("Sensor params is not a JSON object")
  const edit = psw !== undefined ? !row?.same : clear.has("psw") && !!row?.has_psw
  if (edit) {
    out.changes.push({ field: "psw", before: null, after: psw === undefined ? "removed" : "set" })
    out.changed = true
  }
  if (dry || !out.changed) return out
  if (remove) await q("delete from meteo_sensors where auth=$1 and hwid=$2", [auth, hwid])
  else if (add)
    await q(
      `insert into meteo_sensors(auth,hwid,st,params) values ($1,$2,$3,
    case when $4::text is not null then jsonb_build_object('psw',$4::text) end)`,
      [auth, hwid, st, psw ?? null],
    )
  else
    await q(
      `update meteo_sensors set st=$3,params=case when not $5::boolean then params
    when $4::text is null then params - 'psw' else coalesce(params,'{}'::jsonb) || jsonb_build_object('psw',$4::text) end
    where auth=$1 and hwid=$2`,
      [auth, hwid, st, psw ?? null, edit],
    )
  return out
}
