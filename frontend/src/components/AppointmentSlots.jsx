import React, { useEffect, useState } from "react";
import { Api } from "../api/api";
import "../styles/AppointmentSlots.css";

const clinic = { timeZone: "Asia/Kolkata" };
const weekday = new Intl.DateTimeFormat("en-IN", { ...clinic, weekday: "short" });
const shortDate = new Intl.DateTimeFormat("en-IN", { ...clinic, day: "numeric", month: "short" });
const time = new Intl.DateTimeFormat("en-IN", {
  ...clinic, hour: "numeric", minute: "2-digit", hour12: true,
});
const fullDate = new Intl.DateTimeFormat("en-IN", { ...clinic, dateStyle: "full" });

function TimeOptions({ day, value, onChange }) {
  const [period, setPeriod] = useState("");
  const groups = { Morning: [], Afternoon: [], Evening: [] };
  for (const slot of day.slots) {
    // Slot timestamps include the clinic's local time and UTC offset.
    const hour = Number(slot.slice(11, 13));
    groups[hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : "Evening"].push(slot);
  }
  const periods = Object.keys(groups).filter(name => groups[name].length);
  const active = groups[period]?.length ? period : periods[0];

  return (
    <div role="group" aria-label="Available times">
      <div className="slot-heading">
        <span className="label">Available times</span>
        <span>India time (IST)</span>
      </div>
      {periods.length > 1 && (
        <div className="slot-periods">
          {periods.map(name => (
            <button key={name} type="button" aria-pressed={active === name}
              onClick={() => {
                if (active === name) return;
                setPeriod(name);
                onChange("");
              }}>
              {name}
            </button>
          ))}
        </div>
      )}
      <div className="slot-times" key={active}>
        {groups[active].map(slot => (
          <button key={slot} type="button" aria-pressed={value === slot}
            onClick={() => onChange(slot)}>
            {time.format(new Date(slot)).toUpperCase()}
          </button>
        ))}
      </div>
    </div>
  );
}

function AppointmentSlots({ doctor, value, onChange, revision, disabled }) {
  const [pages, setPages] = useState([""]);
  const [date, setDate] = useState("");
  const [schedule, setSchedule] = useState(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const start = pages[pages.length - 1];

  useEffect(() => {
    let current = true;
    let timer;
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    async function load() {
      try {
        const data = await Api.availableSlots(doctor, start, controller.signal);
        if (!current) return;
        setSchedule(data);
        // Refresh when today's earliest start passes, without polling between slots.
        const first = data.days[0];
        if (first?.date === data.today) {
          const delay = Date.parse(first.slots[0]) - Date.now();
          if (delay > 0) timer = setTimeout(load, delay + 100);
        }
      } catch {
        if (current) {
          setSchedule(null);
          setFailed(true);
        }
      } finally {
        if (current) setLoading(false);
      }
    }
    load();
    return () => {
      current = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [doctor, start, revision, reload]);

  const selectedDate = value ? value.slice(0, 10) : date;
  const day = schedule?.days.find(item => item.date === selectedDate) || schedule?.days[0];
  const showYear = schedule?.days.some(item => item.date.slice(0, 4) !== schedule.today.slice(0, 4));

  useEffect(() => {
    if (!disabled && value && (failed || !day?.slots.includes(value))) {
      onChange("", failed ? "" : "That time is no longer available. Please choose another slot.");
    }
  }, [day, value, failed, disabled, onChange]);

  function changePage(nextPages) {
    setLoading(true);
    setPages(nextPages);
    onChange("");
  }

  return (
    <fieldset className="appointment-slots" disabled={disabled || loading} aria-busy={loading}>
      <legend className="sr-only">Choose an appointment</legend>
      <div className="slot-heading">
        <span className="label">Available dates</span>
        {(pages.length > 1 || schedule?.next) && (
          <div className="slot-nav">
            <button type="button" aria-label="Previous dates" disabled={pages.length === 1}
              onClick={() => changePage(pages.slice(0, -1))}>
              <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m12 5-5 5 5 5" /></svg>
            </button>
            <button type="button" aria-label="Next dates" disabled={!schedule?.next}
              onClick={() => changePage([...pages, schedule.next])}>
              <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m8 5 5 5-5 5" /></svg>
            </button>
          </div>
        )}
      </div>
      {failed ? (
        <p role="alert">Couldn’t load available times.{" "}
          <button type="button" onClick={() => setReload(n => n + 1)}>Retry</button>
        </p>
      ) : !schedule ? (
        <p role="status">Checking availability…</p>
      ) : !day ? (
        <p role="status">No open slots {start ? "from this date onward" : "for this doctor"}.{" "}
          {start ? "Try earlier dates." : "Choose another doctor or check back later."}</p>
      ) : (
        <>
          <div className="slot-dates" role="group" aria-label="Available dates">
            {schedule.days.map(item => {
              const first = new Date(item.slots[0]);
              const count = item.slots.length;
              const label = count === 1 ? "1 slot" : `${count} slots`;
              const today = item.date === schedule.today;
              return (
                <button key={item.date} type="button"
                  aria-label={`${today ? "Today, " : ""}${fullDate.format(first)}, ${label}`}
                  aria-pressed={day.date === item.date}
                  onClick={() => {
                    if (day.date === item.date) return;
                    setDate(item.date);
                    onChange("");
                  }}>
                  {today ? "Today" : weekday.format(first)}
                  <strong>
                    {shortDate.format(first)}{" "}
                    {showYear && <small> {item.date.slice(0, 4)}</small>}
                  </strong>
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <TimeOptions key={day.date} day={day} value={value} onChange={onChange} />
        </>
      )}
    </fieldset>
  );
}

export default React.memo(AppointmentSlots);
