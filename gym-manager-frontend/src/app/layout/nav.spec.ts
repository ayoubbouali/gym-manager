import { describe, expect, it } from 'vitest';
import { Permission } from '../core/models';
import { visibleNav } from './nav';

const paths = (granted: Permission[]) => visibleNav((p) => granted.includes(p)).flatMap((g) => g.items.map((i) => i.path));

describe('menu', () => {
  it('le scanner suit la fiche adhérent avec le droit Fiche adhérent', () => {
    const items = paths(['MEMBER_CARD']);
    expect(items).toContain('/scanner');
    expect(items.indexOf('/scanner')).toBe(items.indexOf('/fiche') + 1);
  });

  it('sans le droit Fiche adhérent, pas de scanner', () => {
    expect(paths(['MEMBERS', 'PAYMENTS'])).not.toContain('/scanner');
  });
});
