import { Platform } from "react-native"

// Backend base URL.
//
// Set EXPO_PUBLIC_API_URL for production and for physical-device dev (use the
// host machine's LAN IP, e.g. http://192.168.1.20:4000 — `localhost` on a device
// points at the device itself, not your dev machine).
//
// Defaults when EXPO_PUBLIC_API_URL is unset:
// - Android emulator reaches the host loopback via 10.0.2.2
// - iOS simulator and the web build use localhost
const fromEnv = process.env.EXPO_PUBLIC_API_URL

export const baseUrl =
  fromEnv && fromEnv.length > 0 ? fromEnv : Platform.OS === "android" ? "http://10.0.2.2:4000" : "http://localhost:4000"
