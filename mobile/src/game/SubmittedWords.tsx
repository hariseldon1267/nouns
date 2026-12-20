import { useState } from "react"
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated"

import type { GamePlayer } from "@/game/game-context"
import { countryCodeToFlag } from "@/lib/country"

// Newest word drops in at the top; the rows below slide down to make room.
const ROW_ANIM_MS = 200

// Must match MISSED_TURN_PLACEHOLDER in backend/src/WebSocketManager.ts — a
// missed turn shows as a "---" row scoring 0.
const MISSED_TURN_PLACEHOLDER = "---"

interface SubmittedWordsProps {
  player1: GamePlayer
  player2: GamePlayer
  turnPlayerId: string | null
  wordDefinitions: Record<string, string>
  // Wide layout: fill the sidebar width and show more rows before scrolling.
  wide?: boolean
}

// RN port of frontend/components/SubmittedWords.tsx. Two score panels; the panel
// for whoever's turn it is gets a green header. Words with a known definition are
// tappable to show it.
export default function SubmittedWords({
  player1,
  player2,
  turnPlayerId,
  wordDefinitions,
  wide = false
}: SubmittedWordsProps) {
  const [selectedWord, setSelectedWord] = useState<string | null>(null)

  const open = (word: string) => {
    if (wordDefinitions[word.toLowerCase()]) setSelectedWord(word)
  }

  return (
    <View style={[styles.container, wide && styles.containerWide]}>
      <PlayerColumn
        testID="words-player1"
        player={player1}
        active={player1.id === turnPlayerId}
        definitions={wordDefinitions}
        onWord={open}
        wide={wide}
      />
      <PlayerColumn
        testID="words-player2"
        player={player2}
        active={player2.id === turnPlayerId}
        definitions={wordDefinitions}
        onWord={open}
        wide={wide}
      />

      <Modal visible={!!selectedWord} transparent animationType="fade" onRequestClose={() => setSelectedWord(null)}>
        <Pressable testID="def-backdrop" style={styles.modalBackdrop} onPress={() => setSelectedWord(null)}>
          <View style={styles.modalCard}>
            <Text testID="def-word" style={styles.modalWord}>
              {selectedWord?.toUpperCase()}
            </Text>
            <Text testID="def-text" style={styles.modalDef}>
              {selectedWord ? wordDefinitions[selectedWord.toLowerCase()] : ""}
            </Text>
          </View>
        </Pressable>
      </Modal>
    </View>
  )
}

function PlayerColumn({
  player,
  active,
  definitions,
  onWord,
  testID,
  wide
}: {
  player: GamePlayer
  active: boolean
  definitions: Record<string, string>
  onWord: (word: string) => void
  testID: string
  wide: boolean
}) {
  const flag = player.country ? countryCodeToFlag(player.country) + " " : ""
  return (
    <View style={styles.column} testID={testID}>
      <View style={[styles.header, active && styles.headerActive]}>
        <Text testID="column-player-name" style={[styles.headerName, active && styles.headerNameActive]} numberOfLines={1}>
          {flag}
          {player.name}
        </Text>
        <Text testID="player-score" style={[styles.headerScore, active && styles.headerNameActive]}>{player.score}</Text>
      </View>
      <ScrollView style={[styles.wordList, wide && styles.wordListWide]}>
        {player.words.length === 0 ? (
          <Text style={styles.empty}>No words yet</Text>
        ) : (
          // Newest first. Key by original index (stable) so reanimated sees the
          // same row instances reorder — `entering` fires only for the new word,
          // `layout` slides the rest down. Words are unique within a game, but
          // "---" placeholders repeat, so a positional key beats keying by text.
          player.words
            .map((word, i) => ({ word, i }))
            .reverse()
            .map(({ word, i }) => (
                <Animated.View
                  key={i}
                  entering={FadeInDown.duration(ROW_ANIM_MS)}
                  layout={LinearTransition.duration(ROW_ANIM_MS)}
                >
                  {word === MISSED_TURN_PLACEHOLDER ? (
                    <View testID="missed-turn" style={styles.wordRow}>
                      <Text style={styles.missed}>{MISSED_TURN_PLACEHOLDER}</Text>
                      <Text style={styles.wordScore}>0</Text>
                    </View>
                  ) : (
                    <Pressable
                      style={styles.wordRow}
                      onPress={() => onWord(word)}
                      disabled={!definitions[word.toLowerCase()]}
                    >
                      <Text style={[styles.word, !!definitions[word.toLowerCase()] && styles.wordTappable]}>
                        {word.toUpperCase()}
                      </Text>
                      <Text style={styles.wordScore}>{word.length}</Text>
                    </Pressable>
                  )}
                </Animated.View>
              ))
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flexDirection: "row", gap: 12, width: "100%", maxWidth: 360, alignSelf: "center" },
  containerWide: { maxWidth: "100%" },
  column: { flex: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderWidth: 2,
    borderColor: "#fff",
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  headerActive: { backgroundColor: "#22c55e" },
  headerName: { color: "#fff", fontWeight: "700", fontSize: 13, flexShrink: 1, paddingRight: 6 },
  headerScore: { color: "#fff", fontWeight: "700", fontSize: 13 },
  headerNameActive: { color: "#000" },
  wordList: {
    maxHeight: 132,
    borderWidth: 2,
    borderTopWidth: 0,
    borderColor: "#fff",
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
    backgroundColor: "#1f2937"
  },
  wordListWide: { maxHeight: 260 },
  empty: { color: "#9ca3af", fontSize: 12, textAlign: "center", paddingVertical: 8 },
  wordRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#4b5563"
  },
  word: { color: "#fff", fontWeight: "500", fontSize: 12 },
  wordTappable: { textDecorationLine: "underline" },
  missed: { color: "#fff", fontWeight: "500", fontSize: 12, letterSpacing: 3 },
  wordScore: { color: "#d1d5db", fontSize: 12 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24
  },
  modalCard: {
    backgroundColor: "#1f2937",
    borderColor: "#4b5563",
    borderWidth: 1,
    borderRadius: 10,
    padding: 20,
    width: "100%",
    maxWidth: 340
  },
  modalWord: { color: "#fff", fontSize: 18, fontWeight: "700", marginBottom: 8 },
  modalDef: { color: "#d1d5db", fontSize: 14, lineHeight: 20 }
})
