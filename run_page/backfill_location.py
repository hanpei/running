"""Backfill missing activity locations without reimporting tracks."""

import argparse
import math
import time
from functools import partial
from pathlib import Path

from config import SQL_FILE
from fix_location import get_coordinates_from_polyline
from generator.db import Activity, init_db
from geopy.adapters import RequestsAdapter
from geopy.exc import (
    GeocoderInsufficientPrivileges,
    GeocoderRateLimited,
    GeocoderServiceError,
)
from geopy.geocoders import Nominatim


def backfill(session, geocoder, delay, limit):
    query = (
        session.query(Activity)
        .filter(
            Activity.location_country.is_(None)
            | Activity.location_country.in_(["", "China"]),
            Activity.summary_polyline != "",
        )
        .order_by(Activity.run_id)
    )
    activities = (query.limit(limit) if limit else query).all()
    print(f"Selected {len(activities)} activities")
    locations = {}
    requests = failures = updated = 0
    for activity in activities:
        point = get_coordinates_from_polyline(activity.summary_polyline)
        if not point:
            continue
        if point not in locations:
            if requests:
                time.sleep(delay)
            requests += 1
            lat, lon = point
            try:
                result = geocoder.reverse(f"{lat}, {lon}", language="zh-CN", timeout=15)
            except (GeocoderRateLimited, GeocoderInsufficientPrivileges) as exc:
                raise SystemExit(
                    f"{type(exc).__name__}: stopping after {updated} updates"
                ) from None
            except GeocoderServiceError as exc:
                print(f"Request {requests} failed: {type(exc).__name__}")
                result = None

            if not result or str(result) == "China":
                failures += 1
                if failures >= 5:
                    raise SystemExit(f"5 consecutive failures after {updated} updates")
                continue
            failures = 0
            locations[point] = str(result)

        activity.location_country = locations[point]
        # Keep each result durable even if Actions kills the step during a request.
        session.commit()
        updated += 1
        if updated % 50 == 0:
            print(f"Updated {updated} activities in {requests} requests")
    print(f"Updated {updated}/{len(activities)} activities in {requests} requests")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=Path(SQL_FILE))
    parser.add_argument("--delay", type=float, default=2)
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()
    if not args.db.is_file():
        parser.error("Database does not exist")
    if not math.isfinite(args.delay) or args.delay < 1.1:
        parser.error("--delay must be at least 1.1 seconds")
    if args.limit < 0:
        parser.error("--limit must be non-negative")

    geocoder = Nominatim(
        user_agent="running_page-location-backfill",
        adapter_factory=partial(RequestsAdapter, max_retries=0),
    )
    with init_db(args.db) as session:
        backfill(session, geocoder, args.delay, args.limit)


if __name__ == "__main__":
    main()
