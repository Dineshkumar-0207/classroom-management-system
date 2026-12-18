export const permissions = {
  admin: {
    viewBookingHistory: true,
    manageBookings: true,
    manageTimetable: true,
    manageClassrooms: true,
    manageMaintenance: true,
    reportComplaint: true,
    markNotificationRead: true
  },
  hod: {
    viewBookingHistory: true,
    manageBookings: true,
    manageTimetable: true,
    manageClassrooms: true,
    manageMaintenance: true,
    reportComplaint: true,
    markNotificationRead: true
  },
  faculty: {
    viewBookingHistory: true,
    manageBookings: true,
    completeClass: true,
    cancelClass: true,
    reportComplaint: true,
    markNotificationRead: true
  },
  class_representative: {
    viewBookingHistory: true,
    manageBookings: true,
    completeClass: true,
    reportComplaint: true,
    markNotificationRead: true
  },
  lab_incharge: {
    viewBookingHistory: true,
    manageBookings: true,
    manageClassrooms: true,
    reportComplaint: true,
    markNotificationRead: true
  },
  maintenance_staff: {
    manageMaintenance: true,
    reportComplaint: true,
    markNotificationRead: true
  },
  student: {
    viewBookingHistory: true,
    viewOnly: true
  }
};

export function can(role, permission) {
  return Boolean(permissions[role]?.[permission]);
}
