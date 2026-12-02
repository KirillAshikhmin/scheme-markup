import test from 'node:test';
import assert from 'node:assert/strict';
import * as scenarios from '../src/panels/scenarios.js';
import * as files from '../src/panels/file.js';
import * as params from '../src/panels/volumeParams.js';
import { getSetting } from '../src/store.js';
import { appClockNow } from '../src/appClock.js';
import { SCENARIO_TEMPLATES, scenarioIssues } from '../src/scenarioTree.js';
import { simHouse } from './fixtures/simHome.js';
const { project, marks } = simHouse();
test('подготовка шаблона не меняет объект; назначение применяется до единственного создания', () => {
  assert.equal(typeof scenarios.scenariosTemplatePreparation, 'function');
  const before = JSON.stringify(project);
  const template = SCENARIO_TEMPLATES[0];
  const prep = scenarios.scenariosTemplatePreparation(project, template);
  assert.equal(prep.complete, false);
  assert.ok(prep.slots.find(s => s.key === 'motion').choices.some(c => c.markId === marks.ДД1));
  assert.equal(scenarios.scenariosCreatePrepared(project, template, {}), null);
  const made = scenarios.scenariosCreatePrepared(project, template, { motion: marks.ДД1, light: marks.С1 });
  assert.equal(made.project.scenarios.length, (project.scenarios || []).length + 1);
  assert.deepEqual(scenarioIssues(made.project, made.project.scenarios.at(-1)), []);
  assert.equal(JSON.stringify(project), before);
});
test('незаполненный шаблон создаётся только явно, неверное устройство не назначается', () => {
  assert.equal(typeof scenarios.scenariosCreatePrepared, 'function');
  const template = SCENARIO_TEMPLATES[0];
  assert.equal(scenarios.scenariosCreatePrepared(project, template, { motion: marks.С1 }), null);
  const made = scenarios.scenariosCreatePrepared(project, template, {}, { allowIncomplete: true });
  assert.ok(scenarioIssues(made.project, made.project.scenarios.at(-1)).length > 0);
});
test('инженерный вид — локальная настройка, часы остаются тем же объектом', async () => {
  const now = Date.now(); const clock = appClockNow(now);
  params.volumeParamsFlag('engineering', true);
  assert.equal(params.volumeParamsRead().engineering, true);
  assert.equal(appClockNow(now), clock);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(await getSetting('volumeEngineering'), true);
  params.volumeParamsFlag('engineering', false);
  assert.equal(params.volumeParamsRead().engineering, false);
});
test('статус различает локальную копию, ожидание, подтверждённую запись и ошибку', () => {
  assert.equal(typeof files.fileSaveState, 'function');
  assert.equal(files.fileSaveState({dirty:true}).state, 'local');
  assert.equal(files.fileSaveState({dirty:true, pending:true}).state, 'pending');
  assert.equal(files.fileSaveState({dirty:false, folder:'X', permission:'granted', folderSaved:true}).state, 'saved');
  assert.equal(files.fileSaveState({dirty:false}).state, 'local');
  assert.equal(files.fileSaveState({error: new Error('fail'), pending:true}).state, 'error');
  assert.equal(files.fileSaveState({dirty:true, folder:'X', permission:'granted'}).state, 'local');
});


test('нейтральный свет одинаков в полночь и полдень, исходный снимок не меняется', async () => {
  const volume = await import('../src/volume.js');
  assert.equal(typeof volume.volumeEngineeringMood, 'function');
  const night = volume.volumeMood({ minutes: 0 });
  const day = volume.volumeMood({ minutes: 720 });
  const before = JSON.stringify(night);
  assert.deepEqual(volume.volumeEngineeringMood(night, true).tint, volume.volumeEngineeringMood(day, true).tint);
  assert.equal(volume.volumeEngineeringMood(night, true).shadow, null);
  assert.equal(volume.volumeEngineeringMood(night, false), night);
  assert.equal(JSON.stringify(night), before);
});


test('подготовка выбирает сервис с нужной характеристикой, а не первый сервис устройства', () => {
  const template = SCENARIO_TEMPLATES.find(item => item.key === 'leaveHome');
  const before = JSON.stringify(template);
  const made = scenarios.scenariosCreatePrepared(project, template, { button: marks.В1, light1: marks.С1, light2: marks.С2 });
  const scenario = made.project.scenarios.at(-1);
  assert.equal(scenario.targets[0].if.conditions[0].ref.service, 1, 'кнопка у выключателя идёт после реле');
  assert.deepEqual(scenarioIssues(made.project, scenario), []);
  assert.equal(JSON.stringify(template), before);
});

test('файл, переданный браузеру, не выдаётся за подтверждённую запись в папку', () => {
  const downloaded = files.fileSaveState({ dirty:false, downloaded:true, folder:'X', permission:'granted' });
  assert.equal(downloaded.state, 'local');
  assert.match(downloaded.label, /браузеру/);
});

test('успешная запись текущего снимка в папку перекрывает прежнюю ошибку ручной упаковки', () => {
  const current = { id: 'A' };
  const exportFailure = { project: current, error: new Error('temporary pack failure') };
  assert.equal(files.fileSaveState({ project: current, exportFailure }).state, 'error');
  assert.equal(files.fileSaveState({ project: current, exportFailure, folderSaved: true, folder: 'X', permission: 'granted' }).state, 'saved');
});

test('поздняя ошибка упаковки снимка A не загрязняет текущий B или новую редакцию A', () => {
  const old = { id: 'A' };
  const exportFailure = { project: old, error: new Error('late A failure') };
  assert.equal(files.fileSaveState({ project: { id: 'B' }, exportFailure }).state, 'local');
  assert.equal(files.fileSaveState({ project: { id: 'A' }, exportFailure, pending: true }).state, 'pending');
});


test('постоянный статус папки различает настройку, доступ и подтверждённую запись', () => {
  assert.equal(typeof files.fileFolderState, 'function');
  const base = { supported: true, folder: 'Проекты', permission: 'granted' };
  assert.equal(files.fileFolderState({}).state, 'unsupported');
  assert.equal(files.fileFolderState({ supported: true }).state, 'off');
  assert.equal(files.fileFolderState({ ...base, permission: 'prompt' }).state, 'access');
  assert.equal(files.fileFolderState(base).state, 'ready');
  assert.equal(files.fileFolderState({ ...base, downloaded: true }).state, 'ready');
  assert.equal(files.fileFolderState({ ...base, folderSaved: true }).state, 'saved');
  assert.equal(files.fileFolderState({ ...base, folderSaved: true, dirty: true }).state, 'ready');
  assert.equal(files.fileFolderState({ ...base, pending: true }).state, 'pending');
  assert.equal(files.fileFolderState({ ...base, busy: true }).state, 'pending');
  assert.equal(files.fileFolderState({ ...base, error: new Error('disk full') }).state, 'error');
  assert.equal(files.fileFolderState({ ...base, choosing: true }).state, 'choosing');
  assert.equal(files.fileFolderState({ ...base, permission: 'denied', error: new Error() }).state, 'access');
  assert.match(files.fileFolderState(base).title, /Проекты/);
  assert.match(files.fileFolderState({ ...base, permission: 'prompt' }).label, /Разрешить/);
});
