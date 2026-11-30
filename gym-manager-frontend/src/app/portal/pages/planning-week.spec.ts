import { describe, expect, it } from 'vitest';
import { Session, SiteSport } from '../../site/site-data';
import { weekDates, weekLayout } from './planning-week';

const sport = (id: number) => ({ id, name: `S${id}`, color: '#000' }) as SiteSport;
const at = (day: number, start: string, end: string, id = 1): Session => {
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  return { sport: sport(id), day, start: m(start), end: m(end) };
};

describe('planning en semaine : placement', () => {
  it('la grille couvre les heures pleines autour des séances', () => {
    const w = weekLayout([at(1, '08:30', '09:30'), at(3, '18:00', '19:45')]);
    expect(w.from).toBe(8 * 60);
    expect(w.to).toBe(20 * 60);
    expect(w.days.map((d) => d.blocks.length)).toEqual([1, 0, 1, 0, 0, 0, 0]);
  });

  it('deux séances qui se chevauchent se partagent la colonne, une séance seule la prend entière', () => {
    const w = weekLayout([at(2, '18:00', '19:00', 1), at(2, '18:30', '19:30', 2), at(2, '20:00', '21:00', 3)]);
    const [a, b, c] = w.days[1].blocks;
    expect([a.lane, a.lanes]).toEqual([0, 2]);
    expect([b.lane, b.lanes]).toEqual([1, 2]);
    expect([c.lane, c.lanes]).toEqual([0, 1]);
  });

  it('une séance qui commence quand l’autre finit reprend la première voie', () => {
    const w = weekLayout([at(4, '10:00', '12:00', 1), at(4, '10:00', '11:00', 2), at(4, '11:00', '12:00', 3)]);
    expect(w.days[3].blocks.map((b) => [b.session.sport.id, b.lane, b.lanes])).toEqual([[2, 0, 2], [1, 1, 2], [3, 0, 2]]);
  });

  it('la semaine commence le lundi, aussi un dimanche', () => {
    const dates = weekDates(new Date(2026, 10, 29)); // Sunday
    expect(dates[0].getDay()).toBe(1);
    expect(dates[0].getDate()).toBe(23);
    expect(dates[6].getDate()).toBe(29);
  });
});
