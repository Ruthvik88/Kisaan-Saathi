/**
 * The Ask screen's state machine (used with useReducer in App.jsx).
 *
 * phase: idle -> recording -> processing -> idle (answer added to `turns`)
 *                                        -> error (conversation kept)
 * The server is stateless: the client keeps the conversation and sends
 * historyFor(turns) plus clarifyCount with each question.
 */

export const MAX_HISTORY = 6; // server keeps at most 6 entries too
const MAX_TURNS_SHOWN = 20;

export const initialConversation = {
  phase: "idle",
  turns: [],
  clarifyCount: 0,
  errorCode: "",
  notice: "",
  // While processing: { question } (null question = spoken, not yet known).
  pending: null,
};

export function conversationReducer(state, action) {
  switch (action.type) {
    case "recordStart":
      return { ...state, phase: "recording", notice: "", errorCode: "" };

    case "submit":
      return {
        ...state,
        phase: "processing",
        notice: "",
        errorCode: "",
        pending: { question: action.question ?? null },
      };

    case "answer": {
      const d = action.data;
      const turn = {
        id: action.id,
        question: d.transcript,
        answer: d.answer,
        turnType: d.turnType,
        clarifyReason: d.clarifyReason || "",
        recordHistory: d.recordHistory !== false,
        audioUrl: d.audioUrl,
      };
      return {
        ...state,
        phase: "idle",
        pending: null,
        turns: [...state.turns, turn].slice(-MAX_TURNS_SHOWN),
        clarifyCount: d.turnType === "clarify" ? state.clarifyCount + 1 : 0,
      };
    }

    case "fail":
      if (action.code === "cancelled") return { ...state, phase: "idle", pending: null };
      // An accidental tap is a note under the mic, not an error.
      if (action.code === "tooShort") {
        return { ...state, phase: "idle", pending: null, notice: "tooShort" };
      }
      return { ...state, phase: "error", pending: null, errorCode: action.code || "server" };

    case "dismissError":
      return { ...state, phase: "idle", errorCode: "" };

    case "newTopic":
      return { ...state, turns: [], clarifyCount: 0, notice: "" };

    default:
      return state;
  }
}

/** Conversation sent with the next question (newest last). */
export function historyFor(turns) {
  const entries = [];
  for (const turn of turns) {
    // Unreliable audio and server-excluded turns (give-up) never go back.
    if (!turn.recordHistory) continue;
    if (turn.turnType === "clarify" && turn.clarifyReason === "low_confidence") continue;
    if (!turn.question || !turn.answer) continue;
    entries.push({ role: "user", text: turn.question }, { role: "assistant", text: turn.answer });
  }
  return entries.slice(-MAX_HISTORY);
}
