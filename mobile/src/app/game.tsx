import { useRouter } from "expo-router"
import { useEffect, useState } from "react"
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { apiFetch } from "@/api/client"
import { useAuth } from "@/auth/auth-context"
import GameBoard from "@/game/GameBoard"
import PreGameView from "@/game/PreGameView"
import SubmittedWords from "@/game/SubmittedWords"
import { useGame } from "@/game/game-context"

const formatTime = (seconds: number) => {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${s < 10 ? "0" : ""}${s}`
}

// The gameplay route. Renders the pre-game ready screen or the live board based on
// the shared game phase; navigates back to the lobby when the game is left or the
// pre-game is cancelled. Ported from the preGame/inGame branches of
// frontend/pages/index.tsx.
export default function GameScreen() {
  const router = useRouter()
  const { currentUserId } = useAuth()
  const {
    phase,
    grid,
    player1,
    player2,
    turnPlayerId,
    isMyTurn,
    lastNewLetterCell,
    highlightCells,
    wordDefinitions,
    remainingTime,
    result,
    endReason,
    ratingChange,
    wordError,
    selectedCells,
    newLetterCell,
    word,
    lastSubmittedWord,
    messages,
    unreadCount,
    chatOpen,
    selectCell,
    dragSelectCell,
    placeLetter,
    resetSelection,
    submit,
    quit,
    returnToLobby,
    sendChat,
    openChat,
    closeChat
  } = useGame()

  const [confirmQuit, setConfirmQuit] = useState(false)
  const [messageInput, setMessageInput] = useState("")
  // Definition popup for the word currently being built (port of the web
  // ButtonContainer's clickable current word → /api/word/:word lookup).
  const [defWord, setDefWord] = useState<string | null>(null)
  const [defText, setDefText] = useState<string | null>(null)

  const onSendChat = () => {
    sendChat(messageInput)
    setMessageInput("")
  }

  // The word shown in the box: the in-progress selection, or — once cleared —
  // the last word submitted in the game (visible to both players).
  const wordToShow = word.length > 0 ? word : lastSubmittedWord

  const lookUpCurrentWord = async () => {
    if (wordToShow.length === 0) return
    try {
      const res = await apiFetch(`/api/word/${wordToShow.toLowerCase()}`)
      const data = await res.json()
      setDefWord(wordToShow)
      setDefText(data.exists ? data.description : null)
    } catch {
      setDefWord(wordToShow)
      setDefText(null)
    }
  }

  // Once the game is over (cancelled or returned to lobby), leave this route. Pop
  // back to the lobby that pushed us rather than replace() — replace() would leave
  // the original lobby underneath and mount a second one (duplicate screens).
  useEffect(() => {
    if (phase === "idle") {
      if (router.canGoBack()) router.back()
      else router.replace("/")
    }
  }, [phase, router])

  if (phase === "preGame") {
    return (
      <SafeAreaView style={styles.safe}>
        <PreGameView />
      </SafeAreaView>
    )
  }

  if (phase !== "inGame") {
    return <SafeAreaView style={styles.safe} />
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topBar}>
          {result ? (
            <View style={{ width: 90 }} />
          ) : (
            <Pressable testID="quit-game" style={[styles.btn, styles.btnDanger]} onPress={() => setConfirmQuit(true)}>
              <Text style={styles.btnText}>Quit</Text>
            </Pressable>
          )}
          <Text style={styles.timer}>{result ? "" : formatTime(remainingTime)}</Text>
          {result ? (
            <View style={{ width: 90 }} />
          ) : (
            <Pressable style={[styles.btn, styles.btnPrimary, styles.chatBtn]} onPress={openChat}>
              <Text style={styles.btnText}>Chat</Text>
              {unreadCount > 0 ? (
                <View style={styles.unreadBadge}>
                  <Text style={styles.unreadText}>{unreadCount}</Text>
                </View>
              ) : null}
            </Pressable>
          )}
        </View>

        <Text style={styles.turnText}>{isMyTurn ? "Your turn" : "Opponent's turn"}</Text>

        <GameBoard
          grid={grid}
          selectedCells={selectedCells}
          newLetterCell={newLetterCell}
          lastNewLetterCell={lastNewLetterCell}
          highlightCells={highlightCells}
          isMyTurn={isMyTurn}
          onSelectCell={selectCell}
          onDragCell={dragSelectCell}
          onPlaceLetter={placeLetter}
        />

        <View style={styles.wordBar}>
          {isMyTurn ? (
            <Pressable style={[styles.wordBtn, styles.btnDanger]} onPress={resetSelection}>
              <Text style={styles.btnText}>✕</Text>
            </Pressable>
          ) : (
            <View style={styles.wordBtnSpacer} />
          )}
          <Pressable
            testID="current-word"
            style={styles.currentWordWrap}
            onPress={lookUpCurrentWord}
            disabled={wordToShow.length === 0}
          >
            <Text style={[styles.currentWord, wordToShow.length > 0 && styles.currentWordTappable]}>{wordToShow}</Text>
          </Pressable>
          {isMyTurn ? (
            <Pressable testID="submit-word" style={[styles.wordBtn, styles.btnSuccess]} onPress={submit}>
              <Text style={styles.btnText}>✓</Text>
            </Pressable>
          ) : (
            <View style={styles.wordBtnSpacer} />
          )}
        </View>

        <SubmittedWords
          player1={player1}
          player2={player2}
          turnPlayerId={turnPlayerId}
          wordDefinitions={wordDefinitions}
        />
      </ScrollView>

      {/* Transient word error */}
      {wordError ? (
        <View style={styles.errorToast}>
          <Text style={styles.errorText}>{wordError}</Text>
        </View>
      ) : null}

      {/* Game-end banner */}
      {result ? (
        <View style={styles.endBanner}>
          <Text
            style={[styles.endResult, result === "win" ? styles.win : result === "lose" ? styles.lose : styles.draw]}
          >
            {result === "win" ? "You Win!" : result === "lose" ? "You Lose!" : "Draw!"}
          </Text>
          {endReason ? <Text style={styles.endReason}>{endReason}</Text> : null}
          <Text
            testID="rating-change"
            style={[styles.endRating, ratingChange > 0 ? styles.win : ratingChange < 0 ? styles.lose : styles.draw]}
          >
            {ratingChange > 0 ? "+" : ""}
            {ratingChange}
          </Text>
          <Pressable testID="end-lobby" style={[styles.btn, styles.btnPrimary]} onPress={returnToLobby}>
            <Text style={styles.btnText}>Lobby</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Chat */}
      <Modal visible={chatOpen} transparent animationType="slide" onRequestClose={closeChat}>
        <KeyboardAvoidingView style={styles.chatBackdrop} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={styles.chatCard}>
            <View style={styles.chatHeader}>
              <Text style={styles.chatTitle}>Chat</Text>
              <Pressable onPress={closeChat}>
                <Text style={styles.chatClose}>✕</Text>
              </Pressable>
            </View>
            <ScrollView style={styles.chatMessages} contentContainerStyle={styles.chatMessagesContent}>
              {messages.length === 0 ? (
                <Text style={styles.chatEmpty}>No messages yet</Text>
              ) : (
                messages.map((msg, i) => {
                  const mine = msg.senderId === currentUserId
                  return (
                    <View key={i} style={[styles.bubbleRow, mine ? styles.bubbleRowMine : styles.bubbleRowTheirs]}>
                      <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                        <Text style={styles.bubbleSender}>{msg.senderEmail}</Text>
                        <Text style={styles.bubbleText}>{msg.message}</Text>
                      </View>
                    </View>
                  )
                })
              )}
            </ScrollView>
            <View style={styles.chatInputRow}>
              <TextInput
                style={styles.chatInput}
                value={messageInput}
                onChangeText={setMessageInput}
                placeholder="Type a message…"
                placeholderTextColor="#9ca3af"
                returnKeyType="send"
                onSubmitEditing={onSendChat}
              />
              <Pressable style={[styles.btn, styles.btnPrimary]} onPress={onSendChat}>
                <Text style={styles.btnText}>Send</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Quit confirmation */}
      <Modal visible={confirmQuit} transparent animationType="fade" onRequestClose={() => setConfirmQuit(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Quit the game?</Text>
            <View style={styles.modalActions}>
              <Pressable style={[styles.btn, styles.btnSuccess]} onPress={() => setConfirmQuit(false)}>
                <Text style={styles.btnText}>Play</Text>
              </Pressable>
              <Pressable
                testID="confirm-quit"
                style={[styles.btn, styles.btnDanger]}
                onPress={() => {
                  setConfirmQuit(false)
                  quit()
                }}
              >
                <Text style={styles.btnText}>Quit</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Current-word definition */}
      <Modal visible={!!defWord} transparent animationType="fade" onRequestClose={() => setDefWord(null)}>
        <Pressable testID="def-backdrop" style={styles.modalBackdrop} onPress={() => setDefWord(null)}>
          <View style={styles.defCard}>
            <Text testID="def-word" style={styles.defWord}>
              {defWord?.toUpperCase()}
            </Text>
            <Text testID="def-text" style={styles.defText}>
              {defText || "Word not found in dictionary"}
            </Text>
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#000" },
  content: { padding: 16, gap: 16 },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  timer: { color: "#fff", fontSize: 24, fontWeight: "700" },
  turnText: { color: "#9ca3af", textAlign: "center", fontSize: 14 },
  wordBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 2,
    borderColor: "#fff",
    borderRadius: 6,
    padding: 8,
    width: "100%",
    maxWidth: 360,
    alignSelf: "center"
  },
  wordBtn: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 6 },
  wordBtnSpacer: { width: 48 },
  currentWordWrap: { flex: 1 },
  currentWord: { color: "#fff", fontSize: 20, fontWeight: "700", textAlign: "center" },
  currentWordTappable: { textDecorationLine: "underline" },
  btn: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 8, alignItems: "center" },
  btnText: { color: "#fff", fontWeight: "700" },
  btnDanger: { backgroundColor: "#dc2626" },
  btnSuccess: { backgroundColor: "#16a34a" },
  btnPrimary: { backgroundColor: "#2563eb" },
  errorToast: {
    position: "absolute",
    top: "30%",
    alignSelf: "center",
    backgroundColor: "#dc2626",
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8
  },
  errorText: { color: "#fff", fontWeight: "600" },
  endBanner: {
    position: "absolute",
    top: 60,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    backgroundColor: "#1f2937",
    borderColor: "#4b5563",
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 20
  },
  endResult: { fontSize: 18, fontWeight: "700" },
  endReason: { color: "#9ca3af", fontSize: 12, maxWidth: 120 },
  endRating: { fontSize: 18, fontWeight: "700" },
  win: { color: "#4ade80" },
  lose: { color: "#f87171" },
  draw: { color: "#9ca3af" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.75)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24
  },
  modalCard: {
    backgroundColor: "#1f2937",
    borderRadius: 14,
    padding: 24,
    gap: 16,
    width: "100%",
    maxWidth: 340,
    alignItems: "center"
  },
  modalTitle: { color: "#fff", fontSize: 20, fontWeight: "700" },
  modalActions: { flexDirection: "row", gap: 16 },
  defCard: {
    backgroundColor: "#1f2937",
    borderColor: "#4b5563",
    borderWidth: 1,
    borderRadius: 10,
    padding: 20,
    width: "100%",
    maxWidth: 340
  },
  defWord: { color: "#fff", fontSize: 18, fontWeight: "700", marginBottom: 8 },
  defText: { color: "#d1d5db", fontSize: 14, lineHeight: 20 },
  chatBtn: { flexDirection: "row", alignItems: "center", width: 90, justifyContent: "center" },
  unreadBadge: {
    marginLeft: 6,
    backgroundColor: "#dc2626",
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4
  },
  unreadText: { color: "#fff", fontSize: 11, fontWeight: "700" },
  chatBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  chatCard: {
    backgroundColor: "#111827",
    height: "75%",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16
  },
  chatHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#374151",
    paddingBottom: 10,
    marginBottom: 10
  },
  chatTitle: { color: "#fff", fontSize: 18, fontWeight: "700" },
  chatClose: { color: "#9ca3af", fontSize: 18, fontWeight: "700" },
  chatMessages: { flex: 1 },
  chatMessagesContent: { gap: 8, paddingVertical: 4 },
  chatEmpty: { color: "#9ca3af", textAlign: "center", marginTop: 16 },
  bubbleRow: { flexDirection: "row" },
  bubbleRowMine: { justifyContent: "flex-end" },
  bubbleRowTheirs: { justifyContent: "flex-start" },
  bubble: { maxWidth: "80%", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 },
  bubbleMine: { backgroundColor: "#2563eb" },
  bubbleTheirs: { backgroundColor: "#374151" },
  bubbleSender: { color: "#d1d5db", fontSize: 11, marginBottom: 2 },
  bubbleText: { color: "#fff", fontSize: 14 },
  chatInputRow: { flexDirection: "row", gap: 8, alignItems: "center", paddingTop: 10 },
  chatInput: {
    flex: 1,
    backgroundColor: "#1f2937",
    color: "#fff",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10
  }
})
