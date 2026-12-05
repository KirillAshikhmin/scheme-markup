// Потолочные распределительные коробки для показа в «Объёме». Корпус,
// размеры и короткое обозначение берутся из оборудования узла: единица
// оборудования с привязкой к узлу трассы (location.routingNodeId) и её
// изделие с габаритом. Это чтение объекта; ничего не записывается.
const routingBoxSize = /(\d+)\s*[×xх]\s*(\d+)\s*[×xх]\s*(\d+)/iu;

export function routingCeilingBoxes(project) {
  const nodes = new Map((project.routingNodes || []).map(node => [node.id, node]));
  const equipment = new Map((project.equipment || []).map(item => [item.id, item]));
  const boxes = [];
  for (const unit of project.equipmentUnits || []) {
    if (unit.kind !== "enclosure") continue;
    const nodeId = unit.location?.routingNodeId;
    const node = nodeId ? nodes.get(nodeId) : null;
    if (!node) continue;
    const item = equipment.get(unit.equipmentId);
    const match = [item?.name, unit.evidence?.source, unit.label].filter(Boolean).join(" ").match(routingBoxSize);
    const [widthMm, depthMm, heightMm] = match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [200, 150, 80];
    const label = String(unit.label || node.label || "").split(" · ")[0].trim();
    if (!(widthMm > 0) || !(depthMm > 0) || !(heightMm > 0)) continue;
    boxes.push({ nodeId: node.id, label: label || null, widthMm, depthMm, heightMm });
  }
  return boxes;
}
