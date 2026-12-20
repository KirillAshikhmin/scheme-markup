// Вход потока проверки трасс. Сборка приписывает в конец бандла
// `routingCheckWorkerMain(self)` и кладёт файл рядом со страницами.
//
// Поток получает один объект проекта на расчёт и возвращает замечания с
// ключами словаря. Страница передаёт проект один раз на редакцию; повторный
// выбор кабеля к потоку не обращается. Ответ несёт номер запроса: запоздавший
// результат старой редакции страница не применяет.
import { routingIssueState, validateRouting } from "./checks.js";
import { routingContactGraphWithin } from "./terminals.js";
import { buildRoutingGeometry } from "./geometry.js";

export function routingCheckWorkerMain(scope) {
  scope.onmessage = (event) => {
    const data = event && event.data;
    if (!data || typeof data !== "object" || typeof data.token !== "number" || !data.project) return;
    try {
      const geometry = data.geometry || buildRoutingGeometry(data.project);
      const issues = routingContactGraphWithin(data.project, () => validateRouting(data.project, { geometry }));
      const context = {};
      const validity = data.reports?.map(report => routingIssueState(data.project, report, context));
      scope.postMessage({ token: data.token, issues, validity });
    } catch (error) {
      scope.postMessage({ token: data.token, error: String(error && error.message ? error.message : error) });
    }
  };
}
