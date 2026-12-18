import {can} from "./permissions.js";

export function forbidden(message = "Forbidden: this role cannot perform this action.") {
  const error = new Error(message);
  error.status = 403;
  error.code = "permission-denied";
  return error;
}

export function requirePermission(actor, permission, action) {
  if (!actor?.role || !can(actor.role, permission)) {
    throw forbidden(`Forbidden: ${action} is not permitted for this role.`);
  }
  return actor;
}
