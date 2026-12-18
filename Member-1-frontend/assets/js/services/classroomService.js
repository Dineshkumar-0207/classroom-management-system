import {mockData,clone,delay} from "./mock-data.js";
import {realtime} from "../core/realtime.js";
export async function getClassrooms(filters={}){await delay();return clone(mockData.rooms.filter(room=>Object.entries(filters).every(([key,value])=>!value||String(room[key]).toLowerCase().includes(String(value).toLowerCase()))))}
export async function getRoomDetails(roomId){await delay();const room=mockData.rooms.find(item=>item.id===roomId||item.room===roomId);if(!room)throw new Error("Room not found.");return clone(room)}
export function subscribeClassrooms(listener){return realtime.subscribe("classroom",listener)}


