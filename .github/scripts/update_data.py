import argparse
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


API = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba"
USER_AGENT = "CourtsideNBA/1.0"


def fetch_json(path):
    request = Request(
        f"{API}/{path}",
        headers={"Accept": "application/json", "User-Agent": USER_AGENT},
    )
    with urlopen(request, timeout=30) as response:
        if response.status != 200:
            raise RuntimeError(f"ESPN returned HTTP {response.status} for {path}")
        return json.load(response)


def fetch_optional_json(path):
    try:
        return fetch_json(path)
    except HTTPError as error:
        if error.code != 404:
            raise
        message = f"ESPN endpoint {error.url} returned HTTP 404; standings are unavailable."
        print(f"Warning: {message}")
        return {"error": message}


def save_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def discover_teams(data):
    teams = {}
    pending = [data]
    while pending:
        value = pending.pop()
        if isinstance(value, dict):
            team = value.get("team")
            if isinstance(team, dict) and team.get("id") and (team.get("displayName") or team.get("name")):
                teams[str(team["id"])] = team
            entries = value.get("teams")
            if isinstance(entries, list):
                for entry in entries:
                    item = entry.get("team", entry) if isinstance(entry, dict) else None
                    if isinstance(item, dict) and item.get("id") and (item.get("displayName") or item.get("name")):
                        teams[str(item["id"])] = item
            pending.extend(child for child in value.values() if isinstance(child, (dict, list)))
        elif isinstance(value, list):
            pending.extend(value)
    return sorted(teams.values(), key=lambda team: team.get("displayName") or team.get("name") or "")


def main():
    parser = argparse.ArgumentParser(description="Build static JSON snapshots for Courtside NBA.")
    parser.add_argument("--output-dir", type=Path, required=True)
    output = parser.parse_args().output_dir
    today = datetime.now(ZoneInfo("Asia/Manila")).date()

    teams_data = fetch_json("teams?limit=1000")
    teams = discover_teams(teams_data)
    if not teams:
        raise RuntimeError("The ESPN teams response did not contain any NBA teams.")
    save_json(output / "teams.json", teams_data)
    save_json(output / "standings.json", fetch_optional_json("standings"))
    save_json(output / "injuries.json", fetch_json("injuries"))

    dates = [today + timedelta(days=offset) for offset in range(-29, 15)]
    with ThreadPoolExecutor(max_workers=5) as pool:
        scoreboard_data = list(pool.map(
            lambda day: (day, fetch_json(f"scoreboard?dates={day:%Y%m%d}")),
            dates,
        ))
        rosters = list(pool.map(
            lambda team: (team["id"], fetch_json(f"teams/{team['id']}/roster")),
            teams,
        ))

    for day, data in scoreboard_data:
        save_json(output / "scoreboard" / f"{day:%Y%m%d}.json", data)
    for team_id, data in rosters:
        if not re.fullmatch(r"\d{1,3}", str(team_id)):
            raise RuntimeError(f"Unexpected NBA team ID: {team_id}")
        save_json(output / "rosters" / f"{team_id}.json", data)

    save_json(output / "meta.json", {
        "updatedAt": datetime.now(ZoneInfo("Asia/Manila")).isoformat(timespec="seconds"),
        "source": "ESPN public NBA data feed",
        "scoreboardDays": len(scoreboard_data),
        "teams": len(teams),
    })
    print(f"Generated snapshots for {len(teams)} teams and {len(scoreboard_data)} scoreboard dates.")


if __name__ == "__main__":
    main()
