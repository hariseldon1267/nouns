import { useRouter } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { useAuth } from "@/auth/auth-context"
import { useGame } from "@/game/game-context"
import { useLayout } from "@/hooks/use-layout"
import { countryCodeToFlag } from "@/lib/country"
import { useHeldWhilePressed } from "@/lobby/use-held-while-pressed"
import { useLobby } from "@/lobby/use-lobby"
import { useSocket } from "@/net/socket-context"
import type { OnlineUser } from "@/types"

// Lobby — the authed home screen. Ported from the lobby portion of
// frontend/components/Lobby.tsx + the socket handlers in frontend/pages/index.tsx.
// Shows the player's stats, a Find Match flow, and the online-users list with
// invite / accept / cancel. When a match is found the shared game phase flips to
// "preGame" and we navigate to the gameplay route.
export default function LobbyScreen() {
  const router = useRouter()
  const { currentUserId, email, userName, country, stats, isGuest, logout } = useAuth()
  const { socket, connected, onlineUsers } = useSocket()
  const { phase } = useGame()
  const {
    waitingForResponse,
    receivedInvites,
    isSearching,
    invite,
    acceptInvite,
    cancelInvite,
    findMatch,
    cancelFindMatch
  } = useLobby(socket, currentUserId)

  // Hop to the game route when a game begins — either a fresh match (idle →
  // preGame) or a reconnect that drops straight into play (idle → inGame). Guard
  // on the previous phase so game-start (preGame → inGame) doesn't push twice.
  const prevPhase = useRef(phase)
  useEffect(() => {
    if ((phase === "preGame" || phase === "inGame") && prevPhase.current === "idle") {
      router.push("/game")
    }
    prevPhase.current = phase
  }, [phase, router])

  const { isWide } = useLayout()

  // The list stays put while one of its buttons is being pressed (see the hook).
  const { shown: shownUsers, hold: holdList, release: releaseList } = useHeldWhilePressed(onlineUsers)
  const others = shownUsers.filter((u) => u._id !== currentUserId)

  // Tell the server we're leaving so other players see us drop immediately. Without
  // this the backend keeps us listed for its 10s disconnect grace period (the old
  // web app emitted this too). apiLogout's network round-trip flushes the packet
  // before the socket is torn down.
  const handleLogout = () => {
    socket?.emit("user-logout")
    logout()
  }

  // A guest is a one-time player: logging out ends them for good (the server
  // deletes their record), so they're warned first and offered to sign up.
  const [confirmGuestLogout, setConfirmGuestLogout] = useState(false)
  const onLogoutPressed = () => (isGuest ? setConfirmGuestLogout(true) : handleLogout())

  const guestLogoutDialog = (
    <Modal
      visible={confirmGuestLogout}
      transparent
      animationType="fade"
      onRequestClose={() => setConfirmGuestLogout(false)}
    >
      <View style={styles.modalBackdrop}>
        <View testID="guest-logout-dialog" style={styles.modalCard}>
          <Text style={styles.modalTitle}>Log out of the guest account?</Text>
          <Text style={styles.modalText}>
            Your guest rating and results will be gone. Sign up to keep them.
          </Text>
          <View style={styles.modalActions}>
            <Pressable
              testID="guest-logout-signup"
              style={[styles.btn, styles.btnSuccess]}
              onPress={() => {
                setConfirmGuestLogout(false)
                router.push("/register")
              }}
            >
              <Text style={styles.btnText}>Sign up to keep them</Text>
            </Pressable>
            <Pressable
              testID="guest-logout-confirm"
              style={[styles.btn, styles.btnDanger]}
              onPress={() => {
                setConfirmGuestLogout(false)
                handleLogout()
              }}
            >
              <Text style={styles.btnText}>Log out anyway</Text>
            </Pressable>
          </View>
          <Pressable testID="guest-logout-cancel" onPress={() => setConfirmGuestLogout(false)}>
            <Text style={styles.modalCancel}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )

  // Player stats — tap to open the profile screen
  const statsCard = (
    <Pressable testID="player-stats" style={styles.statsCard} onPress={() => router.push("/profile")}>
      <View style={styles.nameRow}>
        {country ? <Text style={styles.flag}>{countryCodeToFlag(country)}</Text> : null}
        <Text testID="player-name" style={styles.name}>
          {userName || email}
        </Text>
        <Text style={styles.chevron}>›</Text>
      </View>
      <View style={styles.statsRow}>
        <Stat testID="stat-rating" label="Rating" value={stats.rating} color="#d4a017" />
        <Stat testID="stat-wins" label="W" value={stats.wins} color="#2e7d32" />
        <Stat testID="stat-losses" label="L" value={stats.losses} color="#c62828" />
        <Stat testID="stat-draws" label="D" value={stats.draws} color="#555" />
      </View>
      <View style={styles.connRow}>
        <View style={[styles.dot, { backgroundColor: connected ? "#2e7d32" : "#c62828" }]} />
        <Text testID="connection-status" style={styles.connText}>
          {connected ? "Connected" : "Connecting…"}
        </Text>
      </View>
    </Pressable>
  )

  // Guest upsell — only in the lobby, mirrors the web banner
  const guestBanner = isGuest ? (
    <Pressable testID="guest-banner" style={styles.guestBanner} onPress={() => router.push("/register")}>
      <Text style={styles.guestBannerText}>
        You&apos;re playing as a guest. <Text style={styles.guestBannerLink}>Sign up to save your progress →</Text>
      </Text>
    </Pressable>
  ) : null

  const findMatchControl = isSearching ? (
    <View style={styles.searchingRow}>
      <Text style={styles.searchingText}>Searching…</Text>
      <Pressable testID="cancel-find-match" style={[styles.btn, styles.btnDanger]} onPress={cancelFindMatch}>
        <Text style={styles.btnText}>Cancel</Text>
      </Pressable>
    </View>
  ) : (
    <Pressable
      testID="find-match"
      style={[styles.btn, styles.btnSuccess, styles.findBtn, isWide && styles.findBtnWide]}
      onPress={findMatch}
      disabled={!connected}
    >
      <Text style={[styles.btnText, isWide && styles.findBtnWideText]}>Find Match</Text>
    </Pressable>
  )

  const onlineUsersSection = (
    <>
      <Text testID="online-users-heading" style={[styles.sectionTitle, isWide && styles.sectionTitleWide]}>
        Online Users
      </Text>
      <View testID="online-users-list" style={[styles.userList, isWide && styles.userListWide]}>
        {others.length === 0 ? (
          <Text style={styles.empty}>No other players online right now.</Text>
        ) : (
          others.map((user) => (
            <OnlineUserRow
              key={user._id}
              user={user}
              waiting={!!waitingForResponse[user._id]}
              received={!!receivedInvites[user._id]}
              onInvite={() => invite(user._id)}
              onAccept={() => acceptInvite(user._id)}
              onCancel={() => cancelInvite(user._id)}
              onPressIn={holdList}
              onPressOut={releaseList}
            />
          ))
        )}
      </View>
    </>
  )

  const logoutButton = (
    <Pressable testID="logout" style={[styles.btn, styles.btnNeutral]} onPress={onLogoutPressed}>
      <Text style={styles.btnText}>Log out{isGuest ? " (guest)" : ""}</Text>
    </Pressable>
  )

  if (isWide) {
    // Desktop: you + actions on the left, the player list on the right.
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.wideRow}>
          <View style={styles.wideSide}>
            {statsCard}
            {guestBanner}
            {findMatchControl}
            <View style={{ flex: 1 }} />
            {logoutButton}
          </View>
          {guestLogoutDialog}
          <ScrollView style={styles.wideMain} contentContainerStyle={styles.wideMainContent}>
            {onlineUsersSection}
          </ScrollView>
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        {statsCard}
        {guestBanner}
        {findMatchControl}
        {onlineUsersSection}
      </ScrollView>

      {/* Logout pinned to the bottom of the screen, not floating under the
          last online player. */}
      <View style={styles.footer}>{logoutButton}</View>
      {guestLogoutDialog}
    </SafeAreaView>
  )
}

function Stat({ label, value, color, testID }: { label: string; value: number; color: string; testID?: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text testID={testID} style={[styles.statValue, { color }]}>
        {value}
      </Text>
    </View>
  )
}

function OnlineUserRow({
  user,
  waiting,
  received,
  onInvite,
  onAccept,
  onCancel,
  onPressIn,
  onPressOut
}: {
  user: OnlineUser
  waiting: boolean
  received: boolean
  onInvite: () => void
  onAccept: () => void
  onCancel: () => void
  onPressIn: () => void
  onPressOut: () => void
}) {
  const press = { onPressIn, onPressOut }
  const flag = user.country ? countryCodeToFlag(user.country) + " " : ""
  const name = user.userName
  return (
    <View testID={`user-row-${name}`} style={styles.userRow} onPointerDown={onPressIn}>
      <View style={styles.userInfo}>
        <Text style={styles.userName} numberOfLines={1}>
          {flag}
          {name}
        </Text>
        <Text style={styles.userRating}>Rating: {user.rating}</Text>
      </View>
      {waiting ? (
        <Pressable testID="cancel-btn" {...press} style={[styles.btn, styles.btnDanger, styles.rowBtn]} onPress={onCancel}>
          <Text style={styles.btnText}>Cancel</Text>
        </Pressable>
      ) : received ? (
        <Pressable testID="accept-btn" {...press} style={[styles.btn, styles.btnSuccess, styles.rowBtn]} onPress={onAccept}>
          <Text style={styles.btnText}>Accept</Text>
        </Pressable>
      ) : (
        <Pressable testID="invite-btn" {...press} style={[styles.btn, styles.btnPrimary, styles.rowBtn]} onPress={onInvite}>
          <Text style={styles.btnText}>Invite</Text>
        </Pressable>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#111" },
  content: { padding: 20, gap: 16 },
  statsCard: { backgroundColor: "#1f2937", borderRadius: 12, padding: 16, gap: 10, alignItems: "center" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  flag: { fontSize: 22 },
  name: { color: "#fff", fontSize: 18, fontWeight: "600" },
  chevron: { color: "#9ca3af", fontSize: 22, marginLeft: 4 },
  statsRow: { flexDirection: "row", gap: 20 },
  stat: { alignItems: "center" },
  statLabel: { color: "#9ca3af", fontSize: 12 },
  statValue: { fontWeight: "700", fontSize: 16 },
  connRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  connText: { color: "#9ca3af", fontSize: 12 },
  guestBanner: { backgroundColor: "#422006", borderColor: "#a16207", borderWidth: 1, borderRadius: 10, padding: 12 },
  guestBannerText: { color: "#fde68a", fontSize: 14, textAlign: "center" },
  guestBannerLink: { color: "#fbbf24", fontWeight: "700" },
  searchingRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 16 },
  searchingText: { color: "#d4a017", fontSize: 18 },
  sectionTitle: { color: "#fff", fontSize: 20, fontWeight: "700", marginTop: 8 },
  empty: { color: "#9ca3af", textAlign: "center" },
  userList: { gap: 16 },
  userListWide: { gap: 12 },
  userRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    backgroundColor: "#1f2937",
    borderRadius: 10,
    padding: 12
  },
  userInfo: { flexShrink: 1 },
  userName: { color: "#fff", fontSize: 16 },
  userRating: { color: "#9ca3af", fontSize: 13 },
  btn: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowBtn: { paddingVertical: 8 },
  findBtn: { alignSelf: "center", paddingHorizontal: 28 },
  findBtnWide: { alignSelf: "stretch", paddingVertical: 16 },
  findBtnWideText: { fontSize: 18 },
  sectionTitleWide: { marginTop: 0 },
  wideRow: { flex: 1, flexDirection: "row" },
  wideSide: {
    width: 360,
    padding: 24,
    gap: 16,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: "#374151"
  },
  wideMain: { flex: 1 },
  wideMainContent: { padding: 24, gap: 12 },
  footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#374151" },
  btnText: { color: "#fff", fontWeight: "600" },
  btnPrimary: { backgroundColor: "#2563eb" },
  btnSuccess: { backgroundColor: "#15803d" },
  btnDanger: { backgroundColor: "#dc2626" },
  btnNeutral: { backgroundColor: "#4b5563" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.75)",
    alignItems: "center",
    justifyContent: "center",
    padding: 16
  },
  modalCard: {
    backgroundColor: "#1f2937",
    borderRadius: 14,
    padding: 24,
    alignItems: "center",
    gap: 16,
    maxWidth: 420
  },
  modalTitle: { color: "#fff", fontSize: 20, fontWeight: "700", textAlign: "center" },
  modalText: { color: "#d1d5db", fontSize: 15, textAlign: "center" },
  modalActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 12 },
  modalCancel: { color: "#9ca3af", fontSize: 15, padding: 4 }
})
