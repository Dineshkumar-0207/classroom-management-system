export const mockData={
 rooms:[
  {id:"R-101",room:"A-101",building:"Main Block",floor:"Ground",type:"Classroom",capacity:60,department:"CSE",status:"AVAILABLE",facilities:["Projector","AC","Smart Board"],bookings:[{purpose:"CSE 3A Lecture",start:"09:00",end:"10:00"}],maintenance:[]},
  {id:"R-102",room:"A-102",building:"Main Block",floor:"Ground",type:"Classroom",capacity:45,status:"OCCUPIED",department:"ECE",facilities:["Projector","AC"],bookings:[{purpose:"ECE 2B Lecture",start:"10:00",end:"11:00"}],maintenance:[]},
  {id:"R-201",room:"A-201",building:"Main Block",floor:"First",type:"Laboratory",capacity:35,status:"RESERVED",department:"CSE",facilities:["Computers","Projector","AC"],bookings:[{purpose:"AI Lab",start:"11:00",end:"13:00"}],maintenance:[]},
  {id:"R-301",room:"B-301",building:"Science Block",floor:"Second",type:"Classroom",capacity:80,status:"UNDER_MAINTENANCE",department:"Mechanical",facilities:["Projector","Smart Board"],bookings:[],maintenance:[{issue:"Projector failure",restriction:"No bookings until resolved"}]},
  {id:"R-302",room:"B-302",building:"Science Block",floor:"Second",type:"Laboratory",capacity:30,status:"AVAILABLE",department:"Physics",facilities:["Computers","Projector","Wi-Fi"],bookings:[],maintenance:[]},
  {id:"R-401",room:"C-401",building:"Innovation Hub",floor:"Third",type:"Classroom",capacity:120,status:"PENDING_RECALCULATION",department:"Common",facilities:["Projector","Smart Board","AC"],bookings:[],maintenance:[]}
 ],
 timetable:[
  {id:"CLS-101",subject:"Data Structures",department:"CSE",section:"3A",faculty:"Dr. Arjun",room:"A-101",date:"2026-12-18",start:"10:00",end:"11:00",status:"SCHEDULED",actualCompletion:null,originalScheduledStart:"10:00",originalScheduledEnd:"11:00",actualStartTime:null,actualEndTime:null,extendedEndTime:null,isExtended:false,remarks:"",lastUpdatedBy:null,history:[]},
  {id:"CLS-102",subject:"Database Systems",department:"CSE",section:"3B",faculty:"Dr. Meera",room:"A-102",date:"2026-12-18",start:"11:00",end:"12:00",status:"SCHEDULED",actualCompletion:null},
  {id:"CLS-103",subject:"Digital Electronics",department:"ECE",section:"2B",faculty:"Prof. Nithya",room:"A-102",date:"2026-12-18",start:"14:00",end:"15:00",status:"SCHEDULED",actualCompletion:null},
  {id:"CLS-104",subject:"Operating Systems",department:"CSE",section:"3A",faculty:"Dr. Arjun",room:"A-101",date:"2026-12-18",start:"09:00",end:"10:00",status:"ONGOING",actualCompletion:null},
  {id:"CLS-105",subject:"Computer Networks",department:"CSE",section:"3B",faculty:"Dr. Meera",room:"A-102",date:"2026-12-18",start:"08:00",end:"09:00",status:"COMPLETED",actualCompletion:"09:00"},
  {id:"CLS-106",subject:"Cloud Computing",department:"CSE",section:"3A",faculty:"Dr. Karthik",room:"A-201",date:"2026-12-18",start:"16:00",end:"17:00",status:"EXTRA_CLASS",actualCompletion:null},
  {id:"CLS-107",subject:"Data Structures Lab",department:"CSE",section:"3A",faculty:"Dr. Arjun",room:"A-201",date:"2026-12-18",start:"15:00",end:"16:30",status:"EXTENDED",actualCompletion:null}
 ],
 bookings:[
  {id:"BK-1001",room:"A-101",date:"2026-12-19",start:"09:00",end:"10:00",purpose:"Project review",users:24,status:"CONFIRMED",ownerUid:"demo-student"},
  {id:"BK-1002",room:"B-302",date:"2026-12-20",start:"13:00",end:"15:00",purpose:"Robotics workshop",users:28,status:"PENDING_APPROVAL",ownerUid:"demo-faculty"}
 ],
 complaints:[
  {id:"CMP-1001",category:"Projector",building:"Main Block",floor:"First",location:"A-201",description:"Projector flickers intermittently",priority:"HIGH",status:"ASSIGNED",assigned:"Ravi Kumar",originalEstimate:"2026-12-19",latestEstimate:"2026-12-19",delayReason:"",history:[{status:"REPORTED",at:"2026-12-18 09:15"},{status:"ASSIGNED",at:"2026-12-18 10:02"}]},
  {id:"CMP-1002",category:"Electrical",building:"Science Block",floor:"Second",location:"B-301",description:"Socket not working",priority:"CRITICAL",status:"IN_PROGRESS",assigned:"K. Selvam",originalEstimate:"2026-12-18",latestEstimate:"2026-12-18",delayReason:"",history:[{status:"REPORTED",at:"2026-12-18 08:10"},{status:"ASSIGNED",at:"2026-12-18 08:35"},{status:"IN_PROGRESS",at:"2026-12-18 09:20"}]},
  {id:"CMP-1003",category:"Wi-Fi",building:"Innovation Hub",floor:"Third",location:"C-401",description:"Network unavailable",priority:"MEDIUM",status:"OVERDUE",assigned:"Anita",originalEstimate:"2026-12-17",latestEstimate:"2026-12-18",delayReason:"Replacement switch delayed",history:[{status:"REPORTED",at:"2026-12-17 11:00"},{status:"ASSIGNED",at:"2026-12-17 11:25"},{status:"IN_PROGRESS",at:"2026-12-17 12:10"},{status:"OVERDUE",at:"2026-12-18 11:00"}]}
 ],
 notifications:[
  {id:"N-1",type:"EARLY_COMPLETION",title:"Class completed early",message:"Data Structures released A-101 from 10:30 to 11:00.",time:"12 minutes ago",read:false},
  {id:"N-2",type:"BOOKING",title:"Booking confirmed",message:"A-101 is confirmed for 19 Dec, 09:00–10:00.",time:"1 hour ago",read:false},
  {id:"N-3",type:"MAINTENANCE",title:"Critical alert",message:"Electrical issue reported in B-301.",time:"2 hours ago",read:true},
  {id:"N-4",type:"ESTIMATE",title:"Estimate revised",message:"CMP-1003 now has a revised completion date.",time:"Yesterday",read:true}
 ]
};
export function clone(value){return JSON.parse(JSON.stringify(value))}
export function delay(ms=260){return new Promise(resolve=>setTimeout(resolve,ms))}


