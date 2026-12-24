import type { Command } from "./args"
import { type Query, type Row, found } from "./db"

const card =
  "s.st,s.st_id,s.title,s.descr,s.lat,s.lon,s.elev,s.publ,s.created_at,s.closed_at,s.note->>'link' as link"
const sensors = `select n.auth,n.hwid,n.st,coalesce(n.params ? 'psw',false) as has_psw,
  s.closed_at,s.st is null as missing_station,a.auth is null as missing_auth
  from meteo_sensors n left join meteo_stations s on s.st=n.st
  left join meteo_auth a on a.auth=n.auth`

export async function read(q: Query, c: Command) {
  const {
    cmd,
    flags: f,
    args: [id, hwid],
  } = c
  switch (cmd) {
    case "auth list":
      return {
        items: await q(`select a.auth,count(n.hwid)::int as sensors from meteo_auth a
        left join meteo_sensors n on a.auth=n.auth group by a.auth order by a.auth`),
      }
    case "sensor list":
      return {
        items: await q(
          sensors +
            ` where ($1::text is null or n.st=$1) and ($2::text is null or n.auth=$2)
        order by n.auth,n.hwid`,
          [f.station ?? null, f.auth ?? null],
        ),
      }
    case "sensor show":
      return { item: found((await q(sensors + " where n.auth=$1 and n.hwid=$2", [id, hwid]))[0]) }
    case "station list":
      return {
        items: await q(
          `select s.st,s.title,s.publ,s.closed_at,s.lat,s.lon from meteo_stations s
        where ($1::text='all' or (closed_at is null)=($1='open'))
        and ($2::boolean is null or publ=$2)
        and strpos(lower(concat_ws(chr(10),st,title,descr)),lower($3::text))>0 order by st`,
          [f.state ?? "open", f.public === undefined ? null : f.public === "true", f.search ?? ""],
        ),
      }
    default:
      return diagnose(q, c)
  }
}

async function diagnose(q: Query, c: Command) {
  const {
    flags: f,
    args: [id],
  } = c
  const show = c.cmd === "station show"
  const stations = await q(
    `select ${card}, now() as checked_at from meteo_stations s
    where case when $1::text is not null then s.st=$1 else ($2::boolean or s.closed_at is null) end
    order by s.st`,
    [id ?? null, !!f.all],
  )
  if (id) found(stations[0])
  const issues: Row[] = []
  function issue(st: string, level: string, message: string) {
    issues.push({ st, level, message })
  }
  const links = f.activity
    ? []
    : await q(sensors + " where ($1::text is null or n.st=$1) order by n.auth,n.hwid", [id ?? null])
  if (!id)
    for (const n of links) {
      if (n.missing_station) issue(n.st, "error", "Sensor references a missing station")
    }
  const last = f.config
    ? []
    : await q(
        `select st_id,vt,ts,fval from meteo_last
    where $1::int is null or st_id=$1 order by ts desc, vt`,
        [id ? stations[0].st_id : null],
      )
  const ids = stations
    .filter((s) => !f.config && (f.history || !last.some((m) => m.st_id === s.st_id)))
    .map((s) => s.st_id)
  const history = ids.length
    ? await q(
        `select st_id,
    (select ts from meteo_data d where d.st_id=s.st_id order by ts desc limit 1) as ts
    from meteo_stations s where s.st_id=any($1::int[])`,
        ["{" + ids.join(",") + "}"],
      )
    : []
  for (const s of stations) {
    const warn = (message: string) => issue(s.st, "warning", message)
    const error = (message: string) => issue(s.st, "error", message)
    if (!f.activity) {
      s.sensors = links.filter((n) => n.st === s.st).map((n) => ({ auth: n.auth, hwid: n.hwid }))
      if (s.lat == null || s.lon == null) warn("Incomplete coordinates")
      if (!(Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180)) error("Invalid coordinates")
      if (s.closed_at && s.publ) error("Closed station is public")
      if (s.closed_at && s.sensors.length) warn("Closed station still has sensors")
      if (!s.closed_at && !s.sensors.length) warn("No sensors assigned")
      if (links.some((n) => n.st === s.st && n.missing_auth)) error("Sensor references a missing account")
    }
    if (f.config) continue
    const age = (ts: Date) => Math.floor((+s.checked_at - +ts) / 1000)
    const values = last.filter((m) => m.st_id === s.st_id)
    s.summary_ts = values[0]?.ts ?? null
    const hist = history.find((h) => h.st_id === s.st_id)
    if (hist) {
      s.history_ts = hist.ts
      if (f.history && hist.ts?.getTime() !== s.summary_ts?.getTime())
        warn("Summary and history timestamps differ")
    }
    s.last_ts = hist ? hist.ts : s.summary_ts
    s.source = hist ? "meteo_data" : "meteo_last"
    s.age_seconds = s.last_ts ? age(s.last_ts) : null
    if (!s.closed_at && !s.last_ts) warn("No measurement history")
    if (!s.closed_at && s.age_seconds >= c.stale) warn("Station data is stale")
    if (s.closed_at && s.last_ts > s.closed_at) warn("Measurement recorded after closure")
    s.values = values.map(({ vt, ts, fval }) => {
      const age_seconds = age(ts)
      if (!s.closed_at && age_seconds >= c.stale) warn("Stale measurement " + vt)
      return { vt, ts, fval, age_seconds }
    })
  }
  return show ? { item: stations[0] } : { stations, issues }
}
