import { renderEquipmentView } from "./weapons-view.js";

export function renderArmorsView(root, meta, serverKey, query, navigate, signal, onEntry) {
  return renderEquipmentView(root, meta, serverKey, query, "armor", onEntry);
}
