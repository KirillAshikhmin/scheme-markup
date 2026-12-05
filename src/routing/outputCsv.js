// CSV ведомости выдачи: отдельно от presentation.js, потому что tables.js
// тянет за собой рисование плана (`render.js`), а поток расчёта обязан
// оставаться без DOM.
import { toCsv } from "../tables.js";

export function routingOutputCsv(table) {
  return toCsv({ columns: table.headers, rows: table.rows.map(cells => ({ cells })) }, { safeText: true });
}
