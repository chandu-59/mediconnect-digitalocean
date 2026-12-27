from collections import defaultdict
from datetime import date, datetime, time, timedelta

from django.utils import timezone


SLOT_INTERVAL = timedelta(minutes=15)
DATES_PER_PAGE = 3


def slot_starts(day, windows):
    """Return unique appointment starts in clinic time, excluding closing time."""
    starts = set()
    for window in windows:
        if not window.is_active:
            continue
        start = timezone.make_aware(datetime.combine(day, window.start_time))
        end = timezone.make_aware(datetime.combine(day, window.end_time))
        offset = timedelta()
        while offset < end - start:
            starts.add(start + offset)
            offset += SLOT_INTERVAL
    return starts


def available_slots(doctor, start=None):
    """Find the next open dates and the first date of the following page."""
    now = timezone.localtime()
    today = now.date()
    start = max(start or today, today)
    weekly = defaultdict(list)
    for window in doctor.availabilities.filter(is_active=True):
        if window.weekday in range(7) and window.start_time < window.end_time:
            weekly[window.weekday].append(window)

    overrides = defaultdict(list)
    for window in doctor.day_availability_overrides.filter(date__gte=start):
        # Even an entirely inactive set replaces the weekly hours for this date.
        overrides[window.date].append(window)

    result = {"today": today, "days": [], "next": None}
    # Without recurring hours we can jump straight to each one-off date.
    if weekly:
        dates = map(date.fromordinal, range(start.toordinal(), date.max.toordinal() + 1))
    else:
        dates = sorted(overrides)

    booked_through = None
    for day in dates:
        windows = overrides.get(day, weekly.get(day.weekday(), []))
        starts = slot_starts(day, windows)
        if not starts:
            continue
        if booked_through is None or day > booked_through:
            # Fetch only start times, in batches covering four weeks.
            booked_through = day + timedelta(days=min(27, (date.max - day).days))
            booked = set(doctor.appointments.filter(
                scheduled_at__range=(
                    timezone.make_aware(datetime.combine(day, time.min)),
                    timezone.make_aware(datetime.combine(booked_through, time.max)),
                )
            ).exclude(status="cancelled").values_list("scheduled_at", flat=True))
        slots = sorted(slot for slot in starts - booked if slot > now)
        if not slots:
            continue
        if len(result["days"]) == DATES_PER_PAGE:
            result["next"] = day
            break
        result["days"].append({"date": day, "slots": slots})
    return result
