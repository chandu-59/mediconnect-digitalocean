from collections import defaultdict
from datetime import date, datetime, time, timedelta

from django.utils import timezone


DATES_PER_PAGE = 3


def fits_window(start, end, minutes):
    return (minutes > 0 and datetime.combine(date.min, end) - datetime.combine(date.min, start)
            >= timedelta(minutes=minutes))


def slot_lengths(day, windows):
    """Map each full slot to its duration. Prefer the longer visit for duplicate starts."""
    starts = {}
    for window in windows:
        minutes = window.slot_minutes
        if not window.is_active or not fits_window(window.start_time, window.end_time, minutes):
            continue
        start = timezone.make_aware(datetime.combine(day, window.start_time))
        end = timezone.make_aware(datetime.combine(day, window.end_time))
        step = timedelta(minutes=minutes)
        while end - start >= step:
            starts[start] = max(starts.get(start, 0), minutes)
            start += step
    return starts


def busy_intervals(doctor, start, end, exclude_id=None):
    # A visit is shorter than a day. Include earlier starts that extend into the range.
    visits = doctor.appointments.filter(
        scheduled_at__gt=start - timedelta(days=1), scheduled_at__lt=end,
    ).exclude(status="cancelled")
    if exclude_id is not None:
        visits = visits.exclude(pk=exclude_id)
    for at, minutes in visits.order_by("scheduled_at").values_list("scheduled_at", "duration_minutes"):
        finish = at + timedelta(minutes=minutes)
        if finish > start:
            yield at, finish


def free_starts(starts, busy):
    """Sweep ordered visits. Touching endpoints are free, any shared time is busy."""
    visits = iter(busy)
    visit = next(visits, None)
    for start, minutes in sorted(starts.items()):
        while visit and visit[1] <= start:
            visit = next(visits, None)
        if not visit or start + timedelta(minutes=minutes) <= visit[0]:
            yield start


def available_slots(doctor, start=None):
    """Find the next open dates and the first date of the following page."""
    now = timezone.localtime()
    today = now.date()
    start = max(start or today, today)
    weekly = defaultdict(list)
    for window in doctor.availabilities.filter(is_active=True):
        if window.weekday in range(7) and fits_window(window.start_time, window.end_time, window.slot_minutes):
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
        starts = slot_lengths(day, windows)
        if not starts:
            continue
        if booked_through is None or day > booked_through:
            # Batch four weeks, keeping only time ranges for each day.
            booked_through = day + timedelta(days=min(27, (date.max - day).days))
            booked = defaultdict(list)
            for begin, finish in busy_intervals(
                doctor, timezone.make_aware(datetime.combine(day, time.min)),
                timezone.make_aware(datetime.combine(booked_through, time.max)),
            ):
                first, last = timezone.localdate(begin), timezone.localdate(finish)
                booked[first].append((begin, finish))
                if last != first:
                    booked[last].append((begin, finish))
        slots = [slot for slot in free_starts(starts, booked[day]) if slot > now]
        if not slots:
            continue
        if len(result["days"]) == DATES_PER_PAGE:
            result["next"] = day
            break
        result["days"].append({"date": day, "slots": slots})
    return result
