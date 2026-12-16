import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { strings, text } from '../src/strings.js';

const source = readFileSync(new URL('../src/panels/routing.js', import.meta.url), 'utf8');
const cardSource = source.slice(source.indexOf('const issueCard ='), source.indexOf('const drawIssues ='));
const words = strings.routing;
function card(code, evidence) {
  const context = { words, strings, text, Intl, project: {}, data: { cables: [{ id: '29', label: 'К-029' }] },
    issueText: () => 'diagnostic', findScheme: () => null, schemeAnchorOriginMm: () => ({ x: 0, y: 0 }),
    uiEl: (tag, props, children) => ({ tag, ...props, children }) };
  const render = runInNewContext(cardSource + '\nissueCard;', context);
  const result = render({ code, severity: 'incomplete', evidence, refs: [{ collection: 'routingCables', id: '29' }] }, {});
  return Object.fromEntries(result.children.filter((_, i) => i % 2 === 0).map((node, i) => [node.text, result.children[i * 2 + 1].text]));
}

test('карточка пучка показывает обязательный радиус, место и дефицит без выдуманного источника', () => {
  const rows = card('previewBundleBend', { requiredMm: 88, beforeMm: 69.25, afterMm: 100, deficitMm: 18.75 });
  assert.equal(rows[words.issueBendRequired], text('routing.issueDistanceValue', { value: 88 }));
  assert.equal(rows[words.issueBendBefore], text('routing.issueDistanceValue', { value: '69,25' }));
  assert.equal(rows[words.issueBendAfter], text('routing.issueDistanceValue', { value: '100' }));
  assert.equal(rows[words.issueBendDeficit], text('routing.issueDistanceValue', { value: '18,75' }));
  assert.equal(rows[words.issueMissing], words.issueBundleBendAction);
  assert.equal(rows[words.issueCables], 'К-029');
  assert.ok(!(words.issueBendDrawn in rows));
  assert.ok(!(words.issueSource in rows));
});

test('карточка обычного изгиба сохраняет фактический радиус и прежнее действие', () => {
  const rows = card('previewBend', { requiredMm: 88, drawnMm: 40 });
  assert.equal(rows[words.issueBendDrawn], text('routing.issueDistanceValue', { value: 40 }));
  assert.equal(rows[words.issueMissing], words.issueBendAction);
  assert.ok(!(words.issueBendBefore in rows));
});

test('неизвестное место не превращается в NaN в карточке пучка', () => {
  const rows = card('previewBundleBend', { requiredMm: 88, beforeMm: null, afterMm: NaN });
  for (const key of [words.issueBendBefore, words.issueBendAfter, words.issueBendDeficit]) assert.ok(!(key in rows));
});
