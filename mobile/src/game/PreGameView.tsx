import { useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"

import { useGame } from "@/game/game-context"
import { useAuth } from "@/auth/auth-context"
import { countryCodeToFlag } from "@/lib/country"

// Pre-game "ready" screen. RN port of frontend/components/PreGame.tsx — shows both
// players, the potential rating changes, and a Ready button. Back cancels the
// pre-game for both players.
export default function PreGameView() {
  const { currentUserId } = useAuth()
  const { player1, player2, ratingChanges, opponentReady, ready, backToLobby } = useGame()

  const isPlayer1 = currentUserId === player1.id
  const me = isPlayer1 ? player1 : player2
  const opponent = isPlayer1 ? player2 : player1
  const myChanges = isPlayer1 ? ratingChanges?.player1 : ratingChanges?.player2

  // Cosmetic "I pressed ready" flag — the game starts when the server emits
  // game-start once both players are ready.
  const [readyPressed, setReadyPressed] = useState(false)

  const onReady = () => {
    setReadyPressed(true)
    ready()
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Get Ready</Text>

      <View style={styles.players}>
        <PlayerCard label="You" name={me.name} rating={me.rating} country={me.country} />
        <Text style={styles.vs}>VS</Text>
        <PlayerCard label="Opponent" name={opponent.name} rating={opponent.rating} country={opponent.country} />
      </View>

      {myChanges ? (
        <View style={styles.changesCard}>
          <Text style={styles.changesTitle}>Potential Rating Changes</Text>
          <View style={styles.changesRow}>
            <Change label="Win" value={myChanges.win} />
            <Change label="Draw" value={myChanges.draw} />
            <Change label="Lose" value={myChanges.loss} />
          </View>
        </View>
      ) : null}

      <View style={styles.actions}>
        <Pressable testID="back-to-lobby" style={[styles.btn, styles.btnNeutral]} onPress={backToLobby}>
          <Text style={styles.btnText}>Back to Lobby</Text>
        </Pressable>
        <Pressable
          testID="ready-btn"
          style={[styles.btn, styles.btnPrimary, readyPressed && styles.btnDisabled]}
          onPress={onReady}
          disabled={readyPressed}
        >
          <Text style={styles.btnText}>{readyPressed ? "Ready ✓" : "Ready"}</Text>
        </Pressable>
      </View>

      <Text testID="opponent-status" style={opponentReady ? styles.opponentReady : styles.waiting}>
        {opponentReady ? "Opponent is ready!" : "Waiting for opponent…"}
      </Text>
    </View>
  )
}

function PlayerCard({
  label,
  name,
  rating,
  country
}: {
  label: string
  name: string
  rating: number
  country: string | null
}) {
  return (
    <View style={styles.playerCard}>
      <Text style={styles.playerLabel}>{label}</Text>
      {country ? <Text style={styles.flag}>{countryCodeToFlag(country)}</Text> : null}
      <Text testID="pregame-player-name" style={styles.playerName} numberOfLines={1}>
        {name}
      </Text>
      <Text testID="pregame-player-rating" style={styles.playerRating}>Rating: {rating}</Text>
    </View>
  )
}

function Change({ label, value }: { label: string; value: number }) {
  const color = value > 0 ? "#4ade80" : value < 0 ? "#f87171" : "#9ca3af"
  return (
    <View style={styles.change}>
      <Text style={styles.changeLabel}>{label}</Text>
      <Text testID={`rating-change-${label.toLowerCase()}`} style={[styles.changeValue, { color }]}>
        {value > 0 ? "+" : ""}
        {value}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 24 },
  title: { color: "#fff", fontSize: 28, fontWeight: "700" },
  players: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 16 },
  playerCard: { alignItems: "center", flex: 1, gap: 2 },
  playerLabel: { color: "#9ca3af", fontSize: 13 },
  flag: { fontSize: 28 },
  playerName: { color: "#fff", fontSize: 16, fontWeight: "600" },
  playerRating: { color: "#facc15", fontSize: 14 },
  vs: { color: "#6b7280", fontSize: 22, fontWeight: "700" },
  changesCard: { backgroundColor: "#1f2937", borderRadius: 12, padding: 16, width: "100%", maxWidth: 360, gap: 12 },
  changesTitle: { color: "#fff", fontSize: 16, fontWeight: "700", textAlign: "center" },
  changesRow: { flexDirection: "row", justifyContent: "space-around" },
  change: { alignItems: "center" },
  changeLabel: { color: "#9ca3af", fontSize: 12, marginBottom: 2 },
  changeValue: { fontSize: 20, fontWeight: "700" },
  actions: { flexDirection: "row", gap: 12 },
  btn: { paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, alignItems: "center" },
  btnPrimary: { backgroundColor: "#2563eb" },
  btnNeutral: { backgroundColor: "#4b5563" },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: "#fff", fontWeight: "600" },
  waiting: { color: "#facc15", fontSize: 16 },
  opponentReady: { color: "#4ade80", fontSize: 16, fontWeight: "600" }
})
