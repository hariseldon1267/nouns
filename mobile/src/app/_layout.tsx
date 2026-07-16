import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter, useSegments } from "expo-router"
import { ReactNode, useEffect } from "react"
import { ActivityIndicator, Platform, StyleSheet, useColorScheme, View } from "react-native"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { SafeAreaProvider } from "react-native-safe-area-context"

import { AuthProvider, useAuth } from "@/auth/auth-context"
import { GameProvider } from "@/game/game-context"
import { SocketProvider } from "@/net/socket-context"

// The app is a phone-first layout. On a wide desktop browser its full-width rows
// stretch and look broken, so on web we letterbox everything into a centered,
// phone-width column with a subtle frame. No-op on native.
function AppFrame({ children }: { children: ReactNode }) {
  if (Platform.OS !== "web") return <>{children}</>
  return (
    <View style={styles.webBackdrop}>
      <View style={styles.webFrame}>{children}</View>
    </View>
  )
}

const styles = StyleSheet.create({
  webBackdrop: { flex: 1, backgroundColor: "#262626", alignItems: "center" },
  webFrame: {
    flex: 1,
    width: "100%",
    maxWidth: 460,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: "#3f3f46",
    boxShadow: "0 0 40px rgba(0,0,0,0.6)"
  }
})

// Redirects between the auth gate (login) and the app once bootstrap settles.
function RootNavigator() {
  const { ready, isAuthenticated } = useAuth()
  const segments = useSegments()
  const router = useRouter()

  useEffect(() => {
    if (!ready) return
    const onLogin = segments[0] === "login"
    if (!isAuthenticated && !onLogin) {
      router.replace("/login")
    } else if (isAuthenticated && onLogin) {
      router.replace("/")
    }
  }, [ready, isAuthenticated, segments, router])

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator />
      </View>
    )
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="login" />
      <Stack.Screen name="game" />
      <Stack.Screen name="profile" />
      <Stack.Screen name="register" />
      <Stack.Screen name="admin/index" />
      <Stack.Screen name="admin/users" />
      <Stack.Screen name="admin/words" />
    </Stack>
  )
}

export default function RootLayout() {
  const colorScheme = useColorScheme()
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AuthProvider>
          <SocketProvider>
            <GameProvider>
              <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
                <AppFrame>
                  <RootNavigator />
                </AppFrame>
              </ThemeProvider>
            </GameProvider>
          </SocketProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
