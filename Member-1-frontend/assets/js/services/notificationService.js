import {mockData, clone, delay} from "./mock-data.js";
import {requirePermission} from "../core/authorization.js";

export async function getNotifications() {
  await delay();
  return clone(mockData.notifications);
}

export async function markRead(id, actor) {
  requirePermission(actor, "markNotificationRead", "Mark notification read");
  await delay();
  const item = mockData.notifications.find(entry => entry.id === id);
  if (!item) throw new Error("Notification not found.");
  item.read = true;
  return clone(item);
}
