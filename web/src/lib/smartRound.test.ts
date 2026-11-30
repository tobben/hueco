import { describe, expect, it } from 'vitest';
import { goalDone, planCounts, planText, smartButtonText } from './smartRound';

const c = (reason: string | null, isNew: boolean) => ({ reason, isNew });

describe('Dagens runda: vad rundan innehåller', () => {
  it('fördelar korten i tre uteslutande grupper som summerar till antalet', () => {
    const cards = [c('due', false), c('due', false), c('mine', false), c('weak', false), c('weak', true), c('new', true), c('mine', true)];
    expect(planCounts(cards)).toEqual({ total: 7, repeat: 3, weak: 2, fresh: 2 });
  });
  it('en tom runda ger noll överallt och ingen text', () => {
    expect(planCounts([])).toEqual({ total: 0, repeat: 0, weak: 0, fresh: 0 });
    expect(planText(planCounts([]))).toBe('');
  });
  it('texten utelämnar tomma grupper och böjer i singular och plural', () => {
    expect(planText({ total: 10, repeat: 6, weak: 2, fresh: 2 })).toBe('6 repetitioner, 2 svaga punkter, 2 nya ord');
    expect(planText({ total: 2, repeat: 0, weak: 1, fresh: 1 })).toBe('1 svag punkt, 1 nytt ord');
    expect(planText({ total: 1, repeat: 1, weak: 0, fresh: 0 })).toBe('1 repetition');
  });
});

describe('Dagens runda: dagens mål och knappen', () => {
  const stats = (target: number, reached: boolean, reviewed: number) => ({ goal: { target, points: 0, reached }, today: { reviewed, dueRemaining: 0, newRemaining: 0 } });
  it('med poängmål är det målet som avgör', () => {
    expect(goalDone(stats(100, true, 0), 10)).toBe(true);
    expect(goalDone(stats(100, false, 50), 10)).toBe(false);
  });
  it('utan poängmål räknas dagen som klar efter en hel runda', () => {
    expect(goalDone(stats(0, false, 9), 10)).toBe(false);
    expect(goalDone(stats(0, false, 10), 10)).toBe(true);
  });
  it('knappen visar antal kort, "En runda till" när målet är nått och återupptar en påbörjad runda', () => {
    expect(smartButtonText({ cards: 12, done: false, remaining: null })).toBe('Dagens runda · 12 kort');
    expect(smartButtonText({ cards: null, done: false, remaining: null })).toBe('Dagens runda');
    expect(smartButtonText({ cards: 8, done: true, remaining: null })).toBe('En runda till · 8 kort');
    expect(smartButtonText({ cards: 12, done: true, remaining: 4 })).toBe('Fortsätt dagens runda · 4 kvar');
  });
});
