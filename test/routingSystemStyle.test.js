import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTING_SYSTEM_ORDER, ROUTING_SYSTEM_PAINT, routingSystemList, routingSystemPaint, routingSystemRgb, routingSystemText } from '../src/routing/systemStyle.js';

test('шесть систем различимы цветом и знаком, резерв — не седьмая система', () => {
  assert.deepEqual([...ROUTING_SYSTEM_ORDER], ['power', 'dali', 'ledDc', 'ethernet', 'modbusRtu', 'signal']);
  const inks = ROUTING_SYSTEM_ORDER.map(system => ROUTING_SYSTEM_PAINT[system].ink);
  assert.equal(new Set(inks).size, 6, 'цвета систем не повторяются');
  const signs = ROUTING_SYSTEM_ORDER.map(system => ROUTING_SYSTEM_PAINT[system].sign);
  assert.equal(new Set(signs).size, 6, 'у каждой системы свой знак для чёрно-белой печати');
  assert.ok(!Object.hasOwn(ROUTING_SYSTEM_PAINT, 'reserve'), 'резерв — статус кабеля, а не седьмая система');
});

test('неизвестная система получает запасной цвет, а не первый попавшийся тип', () => {
  assert.equal(routingSystemPaint('unknown').ink, routingSystemPaint('').ink);
  assert.notEqual(routingSystemPaint('unknown').ink, routingSystemPaint('power').ink);
  assert.deepEqual(routingSystemRgb(routingSystemPaint('power')), [0xd9 / 255, 0x48 / 255, 0x0f / 255]);
});

test('порядок и подпись комбинированного кабеля устойчивы', () => {
  assert.deepEqual(routingSystemList(['dali', 'power', 'dali']), ['power', 'dali']);
  assert.equal(routingSystemText(['dali', 'power'], { power: 'Силовая', dali: 'DALI' }), 'Силовая + DALI');
});
