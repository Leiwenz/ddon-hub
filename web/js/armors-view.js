import { renderEquipmentView } from "./weapons-view.js";

export function renderArmorsView(root, meta, serverKey, query) {
  return renderEquipmentView(root, meta, serverKey, query, "armor");
}
