import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

// Exercise the shipped, single-file client's rule transforms without starting DSH.
// Expose only the factory's private transforms in this test copy.
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
function transforms() {
  const code = source.replace('const initial = readState();', 'const initial = { scale: 1 };')
    .replace('const SettingsRow = createSettingsRow();', `
      return { scaleRule, restoreRules, sizes: FONT_SIZES, setSize(size) { factor = clampScale(scaleForSize(size)); return factor; } };
    `);
  let client;
  runInNewContext(code, { window: { __ModuleLoader__: { load({ factory }) { client = factory(() => undefined); } } } });
  return client;
}

// A declaration map records writes and priority changes. No layout is simulated.
function rule(selectorText, values = {}) {
  const declarations = new Map(Object.entries(values).map(([key, value]) => [key, [value, '']]));
  const style = {
    getPropertyValue: key => declarations.get(key)?.[0] ?? '',
    getPropertyPriority: key => declarations.get(key)?.[1] ?? '',
    setProperty: (key, value, priority = '') => declarations.set(key, [value, priority]),
    removeProperty: key => declarations.delete(key),
  };
  return { selectorText, style, declarations };
}

const standardTrack = { width: '36px', height: '20px', 'border-radius': '999px', 'padding-top': '2px', 'padding-bottom': '2px' };
const marketTrack = { width: '38px', height: '22px', 'border-radius': '99px', padding: '0px', border: '1px solid' };

for (const [track, thumb, transform] of [
  ['.dshDesktopSettingsToggle', '.dshDesktopSettingsToggleKnob', 'translateX(16px)'],
  ['.tLAQNG_switch', '.tLAQNG_thumb', 'translate(16px)'],
  ['.nUhMVa_switch', '.nUhMVa_switchKnob', null],
]) {
  test(`${track} scales as one unit across all sizes and states`, () => {
    const client = transforms();
    const market = transform === null;
    const base = rule(track, market ? marketTrack : standardTrack);
    const knob = rule(thumb, { width: '16px', height: '16px', 'border-radius': market ? '99px' : '50%',
      ...(market ? { position: 'absolute', top: '2px', left: '2px' } : {}) });
    const states = market ? [
      rule(`${track}On`, { background: 'var(--on)' }), rule(`${track}Mixed`, { background: 'var(--mixed)' }),
      rule(`${track}On ${thumb}, ${track}Mixed ${thumb}`, { left: '18px' }),
    ] : [
      rule(`${track}[aria-checked="true"]`, { background: 'var(--on)' }),
      rule(`${track}[aria-checked="false"] ${thumb}`, { background: 'var(--off)' }),
      rule(`${track}[aria-checked="true"] ${thumb}`, { transform }),
    ];
    const rules = [base, knob, ...states,
      rule(`${track}:focus-visible`, { 'outline-offset': '2px' }), rule(`${track}:disabled`, { opacity: '0.5' })];
    const originals = rules.map(r => new Map(r.declarations));
    assert.deepEqual([...client.sizes], [13, 14, 15, 16, 17, 18, 19, 20]);
    for (const size of [...client.sizes, 16, 13]) {
      const factor = client.setSize(size);
      assert.ok(Math.abs(factor - size / 13) < 0.001);
      for (let scan = 0; scan < 2; scan++) {
        rules.forEach(client.scaleRule);
        const expected = new Map(originals[0]).set('zoom', [String(factor), '']);
        assert.deepEqual(base.declarations, expected);
        for (let i = 1; i < rules.length; i++) assert.deepEqual(rules[i].declarations, originals[i]);
      }
      client.restoreRules();
      rules.forEach((r, i) => assert.deepEqual(r.declarations, originals[i]));
    }
  });
}

test('restore the original zoom and priority, and leave adjacent controls unzoomed', () => {
  const client = transforms();
  const track = rule('.new_hash-1_switch', standardTrack);
  track.style.setProperty('zoom', '0.95', 'important');
  client.setSize(20);
  client.scaleRule(track);
  client.scaleRule(track);
  assert.deepEqual(track.declarations.get('zoom'), ['1.538', 'important']);
  client.restoreRules();
  assert.deepEqual(track.declarations.get('zoom'), ['0.95', 'important']);
  for (const name of ['.dshDesktopSettingsToggleLabel', '.dshDesktopSettingsToggleControl',
    '.dshDesktopSettingsExpander', '.switcher', '.thumbnail', '::-webkit-scrollbar-thumb', '.switch svg']) {
    const other = rule(name, { height: '20px' });
    client.scaleRule(other);
    assert.equal(other.style.getPropertyValue('zoom'), '', name);
  }
});

test('same-name rows and buttons still scale their own text and spacing exactly once', () => {
  const client = transforms();
  client.setSize(20);
  const row = rule('.Y3rpjq_switch', { 'padding-top': '12px', display: 'flex' });
  const button = rule('.lixHYq_switch', { height: '22px', 'font-size': '12px' });
  const rectangle = rule('.other_switch', { ...standardTrack, 'border-radius': '4px' });
  const label = rule('.aaBridgeAppRow > button:not([role="switch"])', { width: '100%' });
  const thumbnail = rule('.X21v0a_thumbnail', { width: '64px', height: '64px' });
  for (const other of [row, button, rectangle, label, thumbnail]) {
    client.scaleRule(other);
    client.scaleRule(other);
    assert.equal(other.style.getPropertyValue('zoom'), '', other.selectorText);
  }
  assert.equal(row.style.getPropertyValue('padding-top'), '18.46px');
  assert.equal(button.style.getPropertyValue('font-size'), '18.46px');
  assert.equal(rectangle.style.getPropertyValue('height'), '30.76px');
  assert.equal(thumbnail.style.getPropertyValue('width'), '98.43px');
  client.restoreRules();
  assert.equal(row.style.getPropertyValue('padding-top'), '12px');
  assert.equal(button.style.getPropertyValue('font-size'), '12px');
});
