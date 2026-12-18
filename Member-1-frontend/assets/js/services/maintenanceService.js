import {mockData, clone, delay} from "./mock-data.js";
import {requirePermission} from "../core/authorization.js";

export async function getComplaints(filters = {}) {
  await delay();
  return clone(mockData.complaints.filter(item =>
    Object.entries(filters).every(([key,value]) => !value || item[key] === value)
  ));
}

export async function createComplaint(payload, actor) {
  requirePermission(actor, "reportComplaint", "Create maintenance complaint");
  await delay();
  if (!payload.category || !payload.building || !payload.location || !payload.description) {
    throw new Error("Category, building, location and description are required.");
  }
  const complaint = {
    id:`CMP-${1000 + mockData.complaints.length + 1}`,
    ...payload,
    reporterUid: actor.uid,
    status:"REPORTED",
    assigned:"Unassigned",
    originalEstimate:"",
    latestEstimate:"",
    delayReason:"",
    history:[{status:"REPORTED", at:new Date().toISOString()}]
  };
  mockData.complaints.push(complaint);
  return clone(complaint);
}

export async function updateStatus(id, status, details = {}, actor) {
  requirePermission(actor, "manageMaintenance", "Update maintenance status");
  await delay();
  const item = mockData.complaints.find(entry => entry.id === id);
  if (!item) throw new Error("Complaint not found.");
  item.status = status;
  if (details.estimate) item.latestEstimate = details.estimate;
  if (details.reason) item.delayReason = details.reason;
  item.history.push({status, at:new Date().toISOString(), ...details});
  return clone(item);
}

export async function acceptTask(id, actor) {
  return updateStatus(id, "ASSIGNED", {}, actor);
}

export async function reviseEstimate(id, estimate, reason, actor) {
  return updateStatus(id, "IN_PROGRESS", {estimate, reason}, actor);
}
