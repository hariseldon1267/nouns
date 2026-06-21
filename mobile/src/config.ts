import { Platform } from "react-native"

// Backend base URL.
//
// Set EXPO_PUBLIC_API_URL to override everything (e.g. a physical-device dev build
// pointing at the host LAN IP — `localhost` on a device points at the device, not
// your dev machine — or a native production build pointing at the deployed API).
//
// Defaults when EXPO_PUBLIC_API_URL is unset:
// - Web production: same origin as the page. The production web bundle is served
//   BY the backend, so API + socket calls are same-origin (and CORS is moot).
// - Web dev (`expo start --web` on :8081): the backend on :4000.
// - Android emulator: host loopback via 10.0.2.2.
// - iOS simulator: localhost.
const fromEnv = process.env.EXPO_PUBLIC_API_URL

function resolveBaseUrl(): string {
  if (fromEnv && fromEnv.length > 0) return fromEnv
  if (Platform.OS === "web") {
    if (__DEV__) return "http://localhost:4000"
    // `window` is undefined during Expo Router's static (Node) render at export
    // time; "" yields same-origin relative requests, which is also correct at
    // runtime once the bundle is served by the backend.
    return typeof window !== "undefined" ? window.location.origin : ""
  }
  if (Platform.OS === "android") return "http://10.0.2.2:4000"
  return "http://localhost:4000"
}

export const baseUrl = resolveBaseUrl()
