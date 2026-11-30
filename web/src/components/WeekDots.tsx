import { weekAria, type WeekDay } from '../lib/game';

/**
 * Veckans sju dagar måndag–söndag som prickar. Informationen bärs av form och inte bara färg: ifylld = spelad, streckad ring = räddad av
 * streakskydd, tom ring = inte spelad, tunn prickad ring = kommer. Dagens prick har dessutom en tjockare ram. Skärmläsare får hela
 * veckan som en mening (`role="img"`), prickarna själva är dekoration. Med `labels` skrivs dagens förkortning under varje prick.
 */
export function WeekDots({ days, labels = false, hidden = false }: { days: WeekDay[]; labels?: boolean; hidden?: boolean }) {
  return (
    <span className={`weekdots${labels ? ' labelled' : ''}`} role={hidden ? undefined : 'img'} aria-label={hidden ? undefined : weekAria(days)} aria-hidden={hidden || undefined} data-testid="week-dots">
      {days.map((d) => (
        <span key={d.date} className="wd" data-state={d.played ? 'played' : d.saved ? 'saved' : d.future ? 'future' : 'missed'} data-today={d.today || undefined}>
          <span className="dot" />
          {labels && <span className="lab">{d.short}</span>}
        </span>
      ))}
    </span>
  );
}
