'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { isoWeek, shortDay } from '@/components/admin/purchasing/deliveries/deliveryFormat';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_MS = 86400000;

/**
 * One inbound week. Clicking a day filters the queue; empty days stay
 * selectable so the foot copy can say "nothing on Thursday".
 */
export default function DeliveryCadence({ days, from, today, selectedDay, onPick, onShift, onReset }) {
  const counts = new Map((days || []).map((row) => [row.date, row.count]));
  const startMs = Date.parse(`${from}T00:00:00Z`);
  const weekDays = WEEKDAYS.map((name, index) => {
    const date = new Date(startMs + index * DAY_MS).toISOString().slice(0, 10);
    const value = counts.get(date) || 0;
    return {
      name,
      date,
      value,
      overdue: Boolean(value && date < today),
      isToday: date === today,
      dayNum: date.slice(-2),
    };
  });
  const selected = weekDays.find((day) => day.date === selectedDay) || null;
  const foot = selected
    ? selected.value
      ? `${selected.value} ${selected.value === 1 ? 'delivery needs' : 'deliveries need'} attention`
      : `No deliveries on ${shortDay(selected.date)}`
    : weekDays.some((day) => day.value)
      ? 'Pick a day to filter the queue'
      : 'No deliveries in this week';

  return (
    <section className="dl-cadence-panel">
      <div className="dl-section-head">
        <div>
          <p className="dl-eyebrow">Week {isoWeek(from)} / inbound</p>
          <h2>Delivery cadence</h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div className="dl-legend">
            <span>
              <i className="orange" /> Overdue
            </span>
            <span>
              <i /> Empty
            </span>
          </div>
          <div className="dl-week-nav">
            <button type="button" onClick={() => onShift(-1)} aria-label="Previous week">
              <ChevronLeft size={14} />
            </button>
            <button type="button" onClick={onReset} aria-label="This week" title="This week">
              ·
            </button>
            <button type="button" onClick={() => onShift(1)} aria-label="Next week">
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      <div className="dl-week-grid">
        {weekDays.map((item) => {
          const selectedNow = selectedDay === item.date;
          return (
            <button
              key={item.date}
              type="button"
              onClick={() => onPick(selectedNow ? '' : item.date)}
              className={`dl-day${selectedNow ? ' selected' : ''}${item.overdue ? ' overdue' : ''}${item.isToday ? ' today' : ''}`}
              aria-pressed={selectedNow}
              aria-label={`${shortDay(item.date)}: ${item.value} deliveries`}
            >
              <span className="dl-day-name">{item.name}</span>
              <span className="dl-day-date">{item.dayNum}</span>
              <span className="dl-day-bar">
                {item.value ? (
                  <b>
                    <span className="dl-day-count-full">
                      {item.value} {item.value === 1 ? 'DELIVERY' : 'DELIVERIES'}
                    </span>
                    <span className="dl-day-count-short">{item.value}</span>
                  </b>
                ) : (
                  <i />
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div className="dl-cadence-foot">
        <span>
          <i /> Today
        </span>
        <p>{foot}</p>
      </div>
    </section>
  );
}
