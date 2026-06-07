import * as SecureStore from "expo-secure-store"
import { Platform } from "react-native"

// Cross-platform small-value storage for tokens and the guest blob.
//
// Native: Keychain (iOS) / Keystore (Android) via expo-secure-store.
// Web (the React Native Web build): localStorage, since SecureStore is not
// available in the browser. The web build therefore trades the httpOnly-cookie
// protection the old Next.js app had for a uniform body-transport flow; revisit
// if the web build ever holds sensitive long-lived sessions.
const isWeb = Platform.OS === "web"

export async function getItem(key: string): Promise<string | null> {
  if (isWeb) {
    if (typeof localStorage === "undefined") return null
    return localStorage.getItem(key)
  }
  return SecureStore.getItemAsync(key)
}

export async function setItem(key: string, value: string): Promise<void> {
  if (isWeb) {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value)
    return
  }
  await SecureStore.setItemAsync(key, value)
}

export async function deleteItem(key: string): Promise<void> {
  if (isWeb) {
    if (typeof localStorage !== "undefined") localStorage.removeItem(key)
    return
  }
  await SecureStore.deleteItemAsync(key)
}
