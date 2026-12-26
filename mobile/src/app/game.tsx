import { useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { useLatest } from "@/hooks/use-latest"
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { apiFetch } from "@/api/client"
import BoardGlow from "@/game/BoardGlow"
import ChatPanel from "@/game/ChatPanel"
import GameBoard from "@/game/GameBoard"
import PreGameView from "@/game/PreGameView"
import SubmittedWords from "@/game/SubmittedWords"
import TurnTimer from "@/game/TurnTimer"
import { useGame, type RematchState } from "@/game/game-context"
import { useLayout, WIDE_MAX_WIDTH } from "@/hooks/use-layout"

const SIDEBAR_WIDTH = 380

// What the result banner says about a rematch.
const REMATCH_STATUS: Record<RematchState, string | null> = {
  none: null,
  sent: "Rematch offered, waiting for your opponent",
  received: "Your opponent wants a rematch",
  unavailable: "Your opponent left: no rematch"
}

// The gameplay route. Renders the pre-game ready screen or the live board based on
// the shared game phase; navigates back to the lobby when the game is left or the
// pre-game is cancelled. Ported from the preGame/inGame branches of
// frontend/pages/index.tsx.
export default function GameScreen() {
  const router = useRouter()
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
    startingWord,
    unreadCount,
    chatOpen,
    rematch,
    selectCell,
    dragSelectCell,
    placeLetter,
    resetSelection,
    submit,
    quit,
    returnToLobby,
    openChat,
    closeChat,
    offerRematch
  } = useGame()

  const [confirmQuit, setConfirmQuit] = useState(false)
  // Definition popup for the word currently being built (port of the web
  // ButtonContainer's clickable current word → /api/word/:word lookup).
  const [defWord, setDefWord] = useState<string | null>(null)
  const [defText, setDefText] = useState<string | null>(null)

  const { width, height, isWide } = useLayout()
  // Phone: board fits the screen width (capped). Wide: as large as fits the window
  // height and the space left beside the sidebar.
  const boardSize = isWide
    ? Math.floor(Math.min(height - 260, Math.min(width, WIDE_MAX_WIDTH) - SIDEBAR_WIDTH - 48, 600))
    : Math.min(width - 32, 360)

  // Wide screens show chat inline and always open — mark it open so incoming
  // messages don't pile up as "unread"; close it again when shrinking back.
  useEffect(() => {
    if (!isWide) return
    openChat()
    return closeChat
  }, [isWide, openChat, closeChat])

  // Desktop keyboard shortcuts: Enter submits the word, Esc clears the selection.
  // Ignored while typing in the chat box. Listens in the capture phase and stops
  // the event: otherwise a just-clicked (focused) cell Pressable would treat Enter
  // as a press and toggle itself out of the word before it's submitted.
  const submitRef = useLatest(submit)
  const resetRef = useLatest(resetSelection)
  useEffect(() => {
    if (Platform.OS !== "web" || phase !== "inGame" || result || !isMyTurn) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.getAttribute?.("data-testid") === "chat-input") return
      if (e.key === "Enter") {
        e.preventDefault()
        e.stopPropagation()
        submitRef.current()
      } else if (e.key === "Escape") {
        e.stopPropagation()
        resetRef.current()
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [phase, result, isMyTurn, submitRef, resetRef])

  // The word shown in the box: the in-progress selection, or — once cleared —
  // the last word submitted in the game (visible to both players), or at the
  // start the starting word, so either player can look it up.
  const wordToShow = word || lastSubmittedWord || startingWord

  const lookUpCurrentWord = async () => {
    if (wordToShow.length === 0) return
    try {
      const res = await apiFetch(`/api/word/${wordToShow.toLowerCase()}`)
      if (!res.ok) throw new Error(`Word lookup failed: ${res.status}`)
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

  const topBar = (
    <View style={[styles.topBar, isWide && { width: boardSize }]}>
      {/* Equal-width side slots keep the timer centred over the board, whatever
          the buttons' widths. */}
      <View style={styles.topBarSide}>
        {result ? null : (
          <Pressable testID="quit-game" style={[styles.btn, styles.btnDanger]} onPress={() => setConfirmQuit(true)}>
            <Text style={styles.btnText}>Quit</Text>
          </Pressable>
        )}
      </View>
      {result ? <View style={{ width: 72 }} /> : <TurnTimer secondsLeft={remainingTime} pulse={isMyTurn} />}
      <View style={[styles.topBarSide, styles.topBarSideEnd]}>
        {/* Wide screens show chat inline in the sidebar, so no Chat button. It
            stays after the game: the conversation can still be read. */}
        {isWide ? null : (
          <Pressable
            testID="open-chat"
            accessibilityRole="button"
            accessibilityLabel={unreadCount > 0 ? `Chat, ${unreadCount} unread` : "Chat"}
            style={[styles.btn, styles.btnPrimary, styles.chatBtn]}
            onPress={openChat}
          >
            <Text style={styles.btnText}>Chat</Text>
            {unreadCount > 0 ? (
              <View testID="chat-unread" style={styles.unreadBadge}>
                <Text style={styles.unreadText}>{unreadCount}</Text>
              </View>
            ) : null}
          </Pressable>
        )}
      </View>
    </View>
  )

  const turnText = <Text testID="turn-indicator" style={styles.turnText}>{isMyTurn ? "Your turn" : "Opponent's turn"}</Text>

  const board = (
    <BoardGlow active={isMyTurn && !result} secondsLeft={remainingTime}>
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
        size={boardSize}
      />
    </BoardGlow>
  )

  const wordBar = (
    <View style={[styles.wordBar, isWide && { maxWidth: boardSize }]}>
      {isMyTurn ? (
        <Pressable style={[styles.wordBtn, styles.btnDanger]} onPress={resetSelection}>
          <Text style={styles.btnText}>✕</Text>
        </Pressable>
      ) : (
        <WordBtnPlaceholder glyph="✕" />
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
        <WordBtnPlaceholder glyph="✓" />
      )}
    </View>
  )

  const submittedWords = (
    <SubmittedWords
      player1={player1}
      player2={player2}
      turnPlayerId={turnPlayerId}
      wordDefinitions={wordDefinitions}
      wide={isWide}
    />
  )

  return (
    <SafeAreaView style={styles.safe}>
      {isWide ? (
        // Desktop: board column on the left, words + always-open chat on the right.
        <View style={styles.wideRow}>
          <View style={styles.wideMain}>
            {topBar}
            {turnText}
            {board}
            {wordBar}
          </View>
          <View style={styles.wideSide}>
            {submittedWords}
            <View style={styles.sideChat}>
              <ChatPanel />
            </View>
          </View>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {topBar}
          {turnText}
          {board}
          {wordBar}
          {submittedWords}
        </ScrollView>
      )}

      {/* Transient word error */}
      {wordError ? (
        <View style={styles.errorToast}>
          <Text testID="word-error" style={styles.errorText}>{wordError}</Text>
        </View>
      ) : null}

      {/* Game-end banner: the result, then Rematch and Lobby */}
      {result ? (
        <View testID="game-end" style={styles.endBanner}>
          <View style={styles.endRow}>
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
          </View>
          {REMATCH_STATUS[rematch] ? (
            <Text testID="rematch-status" style={styles.rematchStatus}>
              {REMATCH_STATUS[rematch]}
            </Text>
          ) : null}
          <View style={styles.endRow}>
            {rematch === "unavailable" ? null : (
              <Pressable
                testID="end-rematch"
                accessibilityRole="button"
                disabled={rematch === "sent"}
                style={[styles.btn, styles.btnSuccess, rematch === "sent" && styles.btnDisabled]}
                onPress={offerRematch}
              >
                <Text style={styles.btnText}>
                  {rematch === "received" ? "Accept rematch" : rematch === "sent" ? "Waiting…" : "Rematch"}
                </Text>
              </Pressable>
            )}
            <Pressable testID="end-lobby" style={[styles.btn, styles.btnPrimary]} onPress={returnToLobby}>
              <Text style={styles.btnText}>Lobby</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Chat */}
      <Modal visible={chatOpen && !isWide} transparent animationType="slide" onRequestClose={closeChat}>
        <KeyboardAvoidingView style={styles.chatBackdrop} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={styles.chatCard}>
            <ChatPanel onClose={closeChat} />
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

// Same box as a word button, invisible: keeps the word bar the same size on the opponent's turn.
function WordBtnPlaceholder({ glyph }: { glyph: string }) {
  return (
    <View style={[styles.wordBtn, styles.wordBtnHidden]} aria-hidden importantForAccessibility="no-hide-descendants">
      <Text style={styles.btnText}>{glyph}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#000" },
  content: { padding: 16, gap: 16 },
  topBar: { flexDirection: "row", alignItems: "center" },
  topBarSide: { flex: 1, alignItems: "flex-start" },
  topBarSideEnd: { alignItems: "flex-end" },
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
  wordBtnHidden: { opacity: 0 },
  currentWordWrap: { flex: 1 },
  currentWord: { color: "#fff", fontSize: 20, fontWeight: "700", textAlign: "center" },
  currentWordTappable: { textDecorationLine: "underline" },
  btn: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 8, alignItems: "center" },
  btnText: { color: "#fff", fontWeight: "700" },
  btnDanger: { backgroundColor: "#dc2626" },
  btnSuccess: { backgroundColor: "#15803d" },
  btnPrimary: { backgroundColor: "#2563eb" },
  btnDisabled: { opacity: 0.6 },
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
    alignItems: "center",
    gap: 10,
    backgroundColor: "#1f2937",
    borderColor: "#4b5563",
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 20
  },
  endRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 16 },
  endResult: { fontSize: 18, fontWeight: "700" },
  rematchStatus: { color: "#d1d5db", fontSize: 13, textAlign: "center" },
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
  wideRow: { flex: 1, flexDirection: "row" },
  wideMain: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  wideSide: {
    width: SIDEBAR_WIDTH,
    padding: 16,
    gap: 16,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: "#374151",
    backgroundColor: "#0b0b0b"
  },
  sideChat: { flex: 1, minHeight: 0, backgroundColor: "#111827", borderRadius: 12, padding: 16 },
})
