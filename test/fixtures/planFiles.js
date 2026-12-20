// Тесты преобразования JSON не хранят подложки настоящих объектов.
// Макеты содержат файл для каждой ссылки, как и рабочий ZIP.
export function planFiles(project) {
  return new Map(project.schemes.filter(s => s.imageId).map(s =>
    [s.imageId, new Blob([String(s.imageId)], {type:"image/png"})]));
}
