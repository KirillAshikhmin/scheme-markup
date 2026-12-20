import test from "node:test";
import assert from "node:assert/strict";
import {getState,setState,restoreDisplayFlags,PLAN_SETTING,GUIDES_SETTING,GRID_SETTING} from "../src/app.js";
import {loadingModels} from "../src/loadingModels.js";

test("ответ хранилища уступает ручному переключению даже после двойного нажатия", async t => {
  globalThis.document = {getElementById:()=>null};
  t.after(() => { delete globalThis.document; });
  const before = getState();
  const restore = restoreDisplayFlags(async key => {
    if (key === PLAN_SETTING) return !before.planShown;
    if (key === GUIDES_SETTING) return !before.guidesShown;
    if (key === GRID_SETTING) return "нет";
    throw Error("не читается");
  });
  setState({planShown:!before.planShown});
  setState({planShown:before.planShown});
  await restore;
  assert.equal(getState().planShown,before.planShown);
  assert.equal(getState().guidesShown,!before.guidesShown);
  assert.equal(getState().gridShown,before.gridShown);
});
test("модели заставки строятся до запуска приложения и совпадают с окном ожидания", () => {
  const buildEarly = new Function("return ("+loadingModels.toString()+")()");
  const models = loadingModels();
  assert.equal(models.length,6);
  assert.deepEqual(buildEarly(),models);
});
