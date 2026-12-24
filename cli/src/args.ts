import { formatHelp } from "./help"

export class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export function requireArg(valid: unknown, message: string): asserts valid {
  if (!valid) throw new Failure(2, message)
}

const fields = "--title TEXT --lat N --lon N --elev N --descr TEXT --link TEXT --public BOOL"
const syntax: Record<string, string> = {
  "station list": "--state open|closed|all --public BOOL --search TEXT",
  "station show": "ST",
  "station add": `ST ${fields}`,
  "station update": `ST ${fields} --clear descr|link|elev`,
  "station close": "ST",
  "station reopen": "ST",
  "sensor list": "--auth AUTH --station ST",
  "sensor show": "AUTH HWID",
  "sensor add": "AUTH HWID --station ST --psw-stdin",
  "sensor update": "AUTH HWID --station ST --psw-stdin --clear psw",
  "sensor remove": "AUTH HWID --yes",
  "auth list": "",
  check: "[ST] --config --activity --all --history --stale AGE",
}
const switches = new Set(["json", "dry-run", "yes", "psw-stdin", "config", "activity", "all", "history"])
const modifies = (cmd: string) => / (add|update|close|reopen|remove)$/.test(cmd)

export function help(args: string[]) {
  const words = args.filter((a) => !a.startsWith("-"))
  const prefix = words.slice(0, words[0] === "check" ? 1 : 2).join(" ")
  const commands = Object.keys(syntax).filter(
    (cmd) => !prefix || cmd === prefix || cmd.startsWith(prefix + " "),
  )
  requireArg(commands.length, "Unknown command")
  return formatHelp(prefix, commands, syntax[prefix], modifies(prefix))
}

export function parse(argv: string[]) {
  const args: string[] = []
  const flags: Record<string, string> = Object.create(null)
  const clear = new Set<string>()
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith("--")) {
      args.push(arg)
      continue
    }
    const key = arg.slice(2)
    requireArg(!(key in flags) || key === "clear", "Duplicate option")
    const v = switches.has(key) ? "true" : argv[++i]
    requireArg(v !== undefined && !v.startsWith("--"), "Missing option value")
    if (key === "clear") {
      requireArg(!clear.has(v), "Duplicate --clear field")
      clear.add(v)
    }
    flags[key] = v
  }
  const group = args.shift()
  const cmd = group === "check" ? group : group + " " + args.shift()
  requireArg(Object.hasOwn(syntax, cmd), "Unknown command. Run meteo-cli --help")
  const write = modifies(cmd)
  const allowed = new Set([...syntax[cmd].split(" "), "--json"])
  if (write) allowed.add("--dry-run")
  for (const key of Object.keys(flags))
    requireArg(allowed.has("--" + key), "Invalid option for this command")
  const count = cmd.endsWith(" list") ? 0 : group === "sensor" ? 2 : 1
  requireArg(cmd === "check" ? args.length <= 1 : args.length === count, "Wrong number of arguments")
  const validId = (s: string, n: number) => s && s.trim() === s && [...s].length <= n
  for (const id of args) requireArg(validId(id, group === "sensor" ? 80 : 40), "Invalid identifier")
  if ("auth" in flags) requireArg(validId(flags.auth, 80), "Invalid auth identifier")
  if ("station" in flags || cmd === "sensor add")
    requireArg(validId(flags.station, 40), "A valid station code is required")
  for (const key of clear) {
    requireArg(
      (group === "sensor" ? ["psw"] : ["descr", "elev", "link"]).includes(key),
      "Invalid field for --clear",
    )
    requireArg(!((key === "psw" ? "psw-stdin" : key) in flags), "Cannot set and clear the same field")
  }
  if (cmd.endsWith(" update"))
    requireArg(
      Object.keys(flags).some((k) => !["dry-run", "json"].includes(k)),
      "No fields to update",
    )
  if (cmd === "sensor remove") requireArg(flags.yes || flags["dry-run"], "Use --yes or --dry-run")
  requireArg(
    ["open", "closed", "all"].includes(flags.state ?? "open"),
    "Expected --state open, closed or all",
  )
  if ("public" in flags)
    requireArg(["true", "false"].includes(flags.public), "Expected --public true or false")
  if (cmd === "station add")
    requireArg(flags.title && flags.lat && flags.lon, "Specify --title, --lat and --lon")
  if ("title" in flags)
    requireArg(
      flags.title.trim() && [...flags.title].length <= 200,
      "Title must contain 1 to 200 characters",
    )
  requireArg([...(flags.descr ?? "")].length <= 2000, "Description exceeds 2000 characters")
  requireArg("lat" in flags === "lon" in flags, "Specify both --lat and --lon")
  for (const k of ["lat", "lon", "elev"]) {
    if (!(k in flags)) continue
    const n = Number(flags[k])
    requireArg(
      /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(flags[k]) &&
        Number.isFinite(n) &&
        Math.abs(n) <= (k === "lat" ? 90 : k === "lon" ? 180 : Infinity),
      `Invalid value for --${k}`,
    )
  }
  requireArg(
    !(flags.all && args.length) &&
      !(flags.config && (flags.activity || flags.history || flags.stale !== undefined)),
    "Incompatible check options",
  )
  const match = /^([1-9]\d*)([mhd])$/.exec(flags.stale ?? "6h")
  const stale = match && Number(match[1]) * { m: 60, h: 3600, d: 86400 }[match[2]]!
  requireArg(stale && Number.isSafeInteger(stale), "Invalid time threshold. Try --stale 6h")
  return { cmd, args, flags, clear, stale, write, dry: !!flags["dry-run"] }
}
export type Command = ReturnType<typeof parse>
