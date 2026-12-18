export const permissions = {
  admin: {
    viewBookingHistory: true,
    manageBookings: true,
    createBooking: true,
    cancelBooking: true,
    manageTimetable: true,
    manageClassStatus: true,
    extendClass: true,
    manageClassrooms: true,
    manageMaintenance: true,
    reportComplaint: true,
    markNotificationRead: true
  },
  hod: {
    viewBookingHistory: true,
    manageBookings: true,
    createBooking: true,
    cancelBooking: true,
    manageTimetable: true,
    manageClassStatus: true,
    extendClass: true,
    manageClassrooms: true,
    manageMaintenance: true,
    reportComplaint: true,
    markNotificationRead: true
  },
  faculty: {
    viewBookingHistory: true,
    manageBookings: true,
    createBooking: true,
    cancelBooking: true,
    completeClass: true,
    manageClassStatus: true,
    cancelClass: true,
    reportComplaint: true,
    markNotificationRead: true
  },
  class_representative: {
    viewBookingHistory: true,
    manageBookings: true,
    cancelBooking: true,
    manageClassStatus: true,
    extendClass: true,
    completeClass: true,
    cancelClass: false,
    reportComplaint: true,
    markNotificationRead: true
  },
  lab_incharge: {
    viewBookingHistory: true,
    manageBookings: true,
    createBooking: true,
    cancelBooking: true,
    createBooking: true,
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
    createBooking: true,
    viewOnly: true
  }
};

export function can(role, permission) {
  return Boolean(permissions[role]?.[permission]);
}
