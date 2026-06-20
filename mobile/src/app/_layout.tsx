import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter, useSegments } from "expo-router"
import { useEffect } from "react"
import { ActivityIndicator, useColorScheme, View } from "react-native"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { SafeAreaProvider } from "react-native-safe-area-context"

import { AuthProvider, useAuth } from "@/auth/auth-context"
import { GameProvider } from "@/game/game-context"
import { SocketProvider } from "@/net/socket-context"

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
                <RootNavigator />
              </ThemeProvider>
            </GameProvider>
          </SocketProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
