import api from "./api";

export async function fetchNearbyEmergencyServices(center, radiusMeters = 15000, signal) {
  const response = await api.get("/emergency-services", {
    params: {
      latitude: center.latitude,
      longitude: center.longitude,
      radiusMeters,
    },
    signal,
  });
  if (!Array.isArray(response.data.services)) {
    throw new Error("The server returned an unexpected emergency-services response.");
  }
  return response.data.services;
}

export const emergencyHotlines = [
  { id: "hotline-112", name: "Emergency response", type: "Police · fire · ambulance", phone: "112", hotline: true, icon: "call" },
  { id: "hotline-181", name: "Women Helpline", type: "24-hour support", phone: "181", hotline: true, icon: "heart" },
  { id: "hotline-1098", name: "Child Helpline", type: "24-hour support", phone: "1098", hotline: true, icon: "happy" },
];
