import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor

BIN = "../target/cli/meteo-cli"
SECRET = "dummy-private-value"


def sql(query):
    return subprocess.check_output(
        ["psql", "-XwAtq", "-v", "ON_ERROR_STOP=1", "-c", query], text=True
    ).strip()


def cli(args, status=0, password="", text=False):
    p = subprocess.run([BIN, *args.split(), *([] if text else ["--json"])],
                       text=True, capture_output=True, input=password)
    assert SECRET not in p.stdout + p.stderr
    assert p.returncode == status, (args, p.returncode, p.stderr, p.stdout[:200])
    return p.stdout if text else json.loads(p.stdout or p.stderr)


assert cli("--version", text=True).startswith("meteo-cli ")
assert "Usage: meteo-cli" in cli("--help", text=True)
station_help = cli("station --help", text=True)
assert "station update" in station_help and "sensor add" not in station_help
add_help = cli("station add --help", text=True)
assert "Usage: meteo-cli station add ST" in add_help
required, optional = add_help.split("Required options")[1].split("\n\nOptions")
assert all(key in required for key in ["--title", "--lat", "--lon"])
assert "--dry-run" in optional and "--clear" not in add_help
assert "--dry-run" not in cli("sensor list --help", text=True)
assert cli("check demo --help", text=True) == cli("check --help", text=True)
for command in ("", "station", "sensor", "auth", "check", "auth list",
                "station list", "station show", "station add", "station update",
                "station close", "station reopen", "sensor list", "sensor show",
                "sensor add", "sensor update", "sensor remove"):
    usage = cli(command + " --help", text=True)
    assert usage.count("Build: ") == 1
    build = usage.splitlines()[-1]
    assert re.fullmatch(r"Build: \d{4}-\d{2}-\d{2} [0-9a-f]{7,40}(-dirty)?", build)
    assert "undefined" not in usage
    assert max(map(len, usage.splitlines())) <= 80, command
assert cli("station show missing", 3)["error"] == "Record not found"
assert "No records found" in cli("station list --search none", text=True)
assert "Dry run" in cli("station update test --title Demo --dry-run", text=True)
assert "Warning" in cli("check test --activity", 5, text=True)
assert cli("check test --activity", 5)["issues"][0]["message"] == "No measurement history"


sql("""insert into meteo_auth values ('_',null),('demo','{"secret":"dummy-private-value"}')""")
assert cli("auth list")["items"]
cli("station add demo --lat 0 --lon 1", 2)
cli("station update test --title bad --title again", 2)
cli("station update test --elev 2 --clear elev", 2)
cli("station update test --public false --bad true", 2)
cli("station show missing", 3)
add = "station add {} --title Demo --lat 0 --lon -10.5 --elev 123 --link example"
assert cli(add.format("demo")+" --dry-run")["dryRun"]
assert sql("select count(*) from meteo_stations") == "1"
with ThreadPoolExecutor(2) as pool:
    list(pool.map(cli, [add.format("demo"), add.format("other")]))
assert sql("select max(st_id) from meteo_stations where st_id<>999") == "2"
cli(add.format("demo"), 4)
assert len(cli("station list --search DEMO --public false")["items"]) == 2
assert not cli("station list --search %")["items"]
assert cli("station show demo")["item"]["link"] == "example"
sql("""update meteo_stations set note=note||'{"unknown":5}' where st='demo'""")
cli("station update demo --clear link --clear elev --public true")
assert sql("select note from meteo_stations where st='demo'") == '{"unknown": 5}'
assert not cli("station update demo --public true")["changed"]
cli("sensor add demo dev --station demo --psw-stdin", password=SECRET+"\n")
assert cli("sensor show demo dev")["item"]["has_psw"]
assert cli("sensor list --auth demo --station demo")["items"]
cli("sensor show demo dev", text=True)
cli("sensor add demo dev --station demo", 4)
cli("sensor update demo dev --psw-stdin", 2, password=SECRET+"\nmore")
sql("""update meteo_sensors set params=params||'{"unknown":7}' where auth='demo'""")
assert not cli("sensor update demo dev --psw-stdin", password=SECRET)["changed"]
cli("sensor update demo dev --clear psw")
assert sql("select params from meteo_sensors where auth='demo'") == '{"unknown": 7}'
assert cli("station close demo")["warnings"]
assert not cli("station close demo")["changed"]
cli("station update demo --public true", 4)
cli("sensor add demo second --station demo", 4)
cli("station reopen demo")
assert not cli("station show demo")["item"]["publ"]
assert cli("sensor update demo dev --station other")["warnings"]
cli("sensor remove demo dev", 2)
cli("sensor remove demo dev --dry-run")
cli("sensor remove demo dev --yes")
cli("sensor show demo dev", 3)
cli("check demo --config", 5)
cli("check demo --activity", 5)
sql("""insert into meteo_data select now()-interval '6 hours',st_id,'t',12 from meteo_stations where st='demo'""")
assert cli("check demo --activity", 5)["stations"][0]["source"] == "meteo_data"
cli("check demo --activity --stale 1d")
sql("""insert into meteo_last select st_id,'t',now(),11,null from meteo_stations where st='demo'""")
cli("check demo --activity")
assert cli("check demo --activity --history", 5)["stations"][0]["source"] == "meteo_data"
sql("""insert into meteo_sensors values ('missing','lost','missing',null)""")
cli("check --all --history", 6)
sql("""alter table meteo_stations add constraint reject_bad check (title <> 'bad')""")
cli("station update demo --title bad --elev 100", 1)
assert sql("select elev is null from meteo_stations where st='demo'") == "t"
sql("insert into meteo_stations(st_id,st) values (998,'reserved_boundary')")
cli(add.format("next"))
assert cli("station show next")["item"]["st_id"] == 1000
cli("station update next --link example")
assert cli("station show next")["item"]["link"] == "example"
cli("station update next --link changed --dry-run")
assert cli("station show next")["item"]["link"] == "example"
sql("update meteo_stations set note='[]' where st='next'")
cli("station update next --link changed", 4)
cli("station list --state all", text=True)
cli("check demo --activity --stale 0h", 2)
cli("check --all demo", 2)
cli("check demo --config --history", 2)
cli("sensor add demo new --station next")
cli("sensor update demo new --station other")
assert cli("sensor show demo new")["item"]["st"] == "other"
print("Integration checks passed")
