import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter, useSegments } from "expo-router"
import Head from "expo-router/head"
import { ReactNode, useEffect } from "react"
import { ActivityIndicator, Platform, StyleSheet, useColorScheme, View } from "react-native"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { SafeAreaProvider } from "react-native-safe-area-context"

import { AuthProvider, useAuth } from "@/auth/auth-context"
import { GameProvider } from "@/game/game-context"
import { COMPACT_MAX_WIDTH, LayoutHydrationProvider, useLayout, WIDE_MAX_WIDTH } from "@/hooks/use-layout"
import { SocketProvider } from "@/net/socket-context"

// Routes that have a dedicated multi-column layout on wide screens. Every other
// route only has the phone layout, so on web it stays letterboxed in a
// phone-width column rather than stretching across a desktop browser.
const WIDE_ROUTES = new Set(["index", "game"])
// Routes whose wide layout fills the whole window edge to edge (no centered column).
const FULL_BLEED_ROUTES = new Set(["login"])

// On web, center the app on a dark backdrop. Wide-capable routes get a desktop-
// width column once the window is past the breakpoint; the rest keep the
// phone-width frame. No-op on native, so phones are unaffected.
function AppFrame({ children }: { children: ReactNode }) {
  const segments = useSegments()
  const { isWide } = useLayout()
  if (Platform.OS !== "web") return <>{children}</>
  const route = segments[0] ?? "index"
  if (isWide && FULL_BLEED_ROUTES.has(route)) return <>{children}</>
  const wide = isWide && WIDE_ROUTES.has(route)
  return (
    <View style={styles.webBackdrop}>
      <View style={[styles.webFrame, { maxWidth: wide ? WIDE_MAX_WIDTH : COMPACT_MAX_WIDTH }]}>{children}</View>
    </View>
  )
}

const styles = StyleSheet.create({
  webBackdrop: { flex: 1, backgroundColor: "#262626", alignItems: "center" },
  webFrame: {
    flex: 1,
    width: "100%",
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
      {/* The browser tab's title (web only; also read by screen readers). */}
      <Head>
        <title>Wordy</title>
      </Head>
      <LayoutHydrationProvider>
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
      </LayoutHydrationProvider>
    </GestureHandlerRootView>
  )
}
