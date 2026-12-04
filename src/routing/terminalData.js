// Shape only: zero references survive deletion and are diagnosed by the reader.
export function routingTerminalRecordValid(record) {
  const id = (value, zero = true) => typeof value === "string" && (zero ? /^(0|[1-9][0-9]*)$/ : /^[1-9][0-9]*$/).test(value) && Number.isSafeInteger(Number(value));
  const text = value => typeof value === "string" && !!value.trim();
  return !!record && typeof record === "object" && !Array.isArray(record) && id(record.id, false) && id(record.nodeId) && typeof record.label === "string"
    && Array.isArray(record.contacts) && record.contacts.length >= 2 && record.contacts.every(contact => contact && typeof contact === "object" && !Array.isArray(contact) && id(contact.portId) && text(contact.signal))
    && new Set(record.contacts.map(contact => JSON.stringify([contact.portId, contact.signal]))).size === record.contacts.length;
}
