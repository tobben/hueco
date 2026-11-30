import { describe, expect, it, vi } from 'vitest';
import { createLifecycle, RESUME_DEBOUNCE_MS } from './lifecycle';

function rig() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  let t = 1_000_000;
  const lc = createLifecycle({ win, doc, now: () => t });
  return {
    lc, win, doc,
    advance: (ms: number) => { t += ms; },
    hide() { doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange')); },
    show() { doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange')); },
    pageshow(persisted: boolean) { win.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })); }
  };
}

describe('lifecycle (iOS suspend/resume)', () => {
  it('rapporterar återupptagning med hur länge appen var borta, och suspend när den göms', () => {
    const r = rig();
    const resumed = vi.fn();
    const suspended = vi.fn();
    r.lc.onResume(resumed);
    r.lc.onSuspend(suspended);
    r.hide();
    expect(suspended).toHaveBeenCalledOnce();
    r.advance(3 * 3600_000);
    r.show();
    expect(resumed).toHaveBeenCalledWith({ reason: 'visible', awayMs: 3 * 3600_000 });
  });

  it('pageshow räknas bara när sidan kom ur bfcache (persisted), inte vid vanlig laddning', () => {
    const r = rig();
    const resumed = vi.fn();
    r.lc.onResume(resumed);
    r.pageshow(false);
    expect(resumed).not.toHaveBeenCalled();
    r.pageshow(true);
    expect(resumed).toHaveBeenCalledWith(expect.objectContaining({ reason: 'pageshow' }));
  });

  it('slår ihop tätt följande händelser (visibilitychange + pageshow + focus) till en återupptagning', () => {
    const r = rig();
    const resumed = vi.fn();
    r.lc.onResume(resumed);
    r.show();
    r.pageshow(true);
    r.win.dispatchEvent(new Event('focus'));
    expect(resumed).toHaveBeenCalledOnce();
    r.advance(RESUME_DEBOUNCE_MS + 1);
    r.win.dispatchEvent(new Event('online'));
    expect(resumed).toHaveBeenCalledTimes(2);
  });

  it('pagehide räknas som suspend, och avregistrering och dispose stoppar anropen', () => {
    const r = rig();
    const suspended = vi.fn();
    const off = r.lc.onSuspend(suspended);
    r.win.dispatchEvent(new Event('pagehide'));
    expect(suspended).toHaveBeenCalledOnce();
    off();
    r.win.dispatchEvent(new Event('pagehide'));
    expect(suspended).toHaveBeenCalledOnce();
    const resumed = vi.fn();
    r.lc.onResume(resumed);
    r.lc.dispose();
    r.advance(10_000);
    r.show();
    expect(resumed).not.toHaveBeenCalled();
  });

  it('fungerar utan webbläsare (tester, SSR) utan att kasta', () => {
    const lc = createLifecycle({ win: undefined, doc: undefined });
    expect(() => lc.onResume(() => undefined)()).not.toThrow();
    lc.dispose();
  });
});
