import * as classroomService from "../services/classroomService.js";
import * as timetableService from "../services/timetableService.js";
import * as bookingService from "../services/bookingService.js";
import * as maintenanceService from "../services/maintenanceService.js";
import * as notificationService from "../services/notificationService.js";
export const services={classroom:classroomService,timetable:timetableService,booking:bookingService,maintenance:maintenanceService,notification:notificationService};
export function serviceError(error){return error?.message||"The service could not complete this request."}


