declare const BUILD_INFO: string

function footer() {
  return "Build: " + (typeof BUILD_INFO === "string" ? BUILD_INFO : "development")
}

const descriptions: Record<string, string> = {
  "station list": "List stations, open by default",
  "station show": "Show a station, its sensors and latest readings",
  "station add": "Create a station, private by default",
  "station update": "Change one or more station fields",
  "station close": "Close and unpublish a station without detaching sensors",
  "station reopen": "Reopen a station without publishing it",
  "sensor list": "List sensor assignments",
  "sensor show": "Show a sensor and its assigned station",
  "sensor add": "Assign a new sensor to an open station",
  "sensor update": "Move a sensor or change its password",
  "sensor remove": "Remove a sensor assignment and keep its history",
  "auth list": "List accounts and sensor counts",
  check: "Check station configuration and activity",
}

const options: Record<string, string> = {
  "--state": "Filter by station state (default: open)",
  "--search": "Find text in the code, title or description",
  "--title": "Station name (up to 200 characters)",
  "--descr": "Station description (up to 2000 characters)",
  "--lat": "Latitude in degrees (-90 to 90)",
  "--lon": "Longitude in degrees (-180 to 180)",
  "--elev": "Elevation in metres",
  "--link": "Station link",
  "--public": "Set visibility (true or false)",
  "--clear": "Clear a field. Repeat for different fields",
  "--station": "Target station code",
  "--auth": "Filter by account ID",
  "--psw-stdin": "Read one line from standard input as the password",
  "--yes": "Confirm removal (required unless using --dry-run)",
  "--config": "Check configuration only",
  "--activity": "Check activity only",
  "--all": "Include closed stations. Omit ST with this option",
  "--history": "Compare the latest readings with stored history",
  "--stale": "Age threshold, e.g. 30m, 6h or 1d (default: 6h)",
  "--dry-run": "Preview changes without writing to the database",
  "--json": "Print results as JSON",
  "--help": "Show help for this command",
  "--version": "Print the CLI version",
}

function section(title: string, rows: string[][]) {
  const width = Math.max(...rows.map(([key]) => key.length))
  return [title, ...rows.map(([key, value]) => "  " + key.padEnd(width) + "  " + value)].join("\n")
}

export function formatHelp(prefix: string, commands: string[], spec?: string, write = false) {
  const common = ["--json", "--help"].map((k) => [k, options[k]])
  if (spec === undefined) {
    const usage = prefix ? prefix + " COMMAND" : "COMMAND"
    const groups = prefix ? [prefix] : ["station", "sensor", "auth", "check"]
    const sections = groups.map((group) => {
      const rows = commands
        .filter((cmd) => cmd.split(" ")[0] === group)
        .map((cmd) => [cmd, descriptions[cmd]])
      const titles: Record<string, string> = {
        station: "Stations",
        sensor: "Sensors",
        auth: "Accounts",
        check: "Diagnostics",
      }
      return section(titles[group], rows)
    })
    if (!prefix) common.push(["--version", options["--version"]])
    return [
      "Usage: meteo-cli " + usage + " [OPTIONS]",
      ...sections,
      section("Options", common),
      "Connection\n  Set PGHOST, PGPORT, PGUSER and PGDATABASE.\n  Use PGPASSWORD or ~/.pgpass for authentication.",
      "For command details, run meteo-cli " + commands[0] + " --help.",
      footer(),
    ].join("\n\n")
  }

  const [args, ...fields] = spec.split(/(?:^| )--/)
  const required: string[][] = []
  const optional: string[][] = []
  for (const field of fields) {
    const key = "--" + field.split(" ")[0]
    const mandatory =
      (prefix === "station add" && ["--title", "--lat", "--lon"].includes(key)) ||
      (prefix === "sensor add" && key === "--station")
    let description = options[key]
    if (prefix === "station list" && key === "--public")
      description = "Filter by visibility (true or false)"
    if (prefix === "sensor list" && key === "--station") description = "Filter by station code"
    const rows = mandatory ? required : optional
    rows.push(["--" + field, description])
  }
  if (write) optional.push(["--dry-run", options["--dry-run"]])
  const usage = ["Usage: meteo-cli", prefix, args, "[OPTIONS]"].filter(Boolean).join(" ")
  const sections = [usage, descriptions[prefix]]
  if (args) {
    const positional =
      args === "AUTH HWID"
        ? [
            ["AUTH", "Account ID"],
            ["HWID", "Sensor hardware ID"],
          ]
        : [[args, "Station code"]]
    sections.push(section("Arguments", positional))
  }
  if (required.length) sections.push(section("Required options", required))
  sections.push(section("Options", [...optional, ...common]))
  if (prefix === "station update") sections.push("Specify --lat and --lon together.")
  if (prefix === "check")
    sections.push("Omit ST to check open stations. Use --config or --activity to limit the scope.")
  sections.push(footer())
  return sections.join("\n\n")
}
