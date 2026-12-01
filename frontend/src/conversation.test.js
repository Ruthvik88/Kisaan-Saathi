import { describe, expect, it } from "vitest";
import { conversationReducer, historyFor, initialConversation } from "./conversation.js";

const answer = (over = {}) => ({
  transcript: "गेहूं कब बोएं?",
  answer: "नवंबर में।",
  turnType: "answer",
  clarifyReason: "",
  recordHistory: true,
  audioUrl: "http://x/v2/audio/1",
  ...over,
});

const run = (actions, state = initialConversation) => actions.reduce(conversationReducer, state);

describe("conversationReducer", () => {
  it("goes idle -> recording -> processing -> idle with the answer in the thread", () => {
    const s = run([
      { type: "recordStart" },
      { type: "submit" },
      { type: "answer", id: "t1", data: answer() },
    ]);
    expect(s.phase).toBe("idle");
    expect(s.turns).toHaveLength(1);
    expect(s.turns[0]).toMatchObject({ id: "t1", question: "गेहूं कब बोएं?", answer: "नवंबर में।" });
    expect(s.pending).toBeNull();
  });

  it("shows a typed question while it is being answered", () => {
    const s = run([{ type: "submit", question: "धान?" }]);
    expect(s.phase).toBe("processing");
    expect(s.pending).toEqual({ question: "धान?" });
  });

  it("counts clarify turns and resets the count after an answer", () => {
    const clarify = answer({ turnType: "clarify", clarifyReason: "ambiguous" });
    let s = run([{ type: "answer", id: "a", data: clarify }, { type: "answer", id: "b", data: clarify }]);
    expect(s.clarifyCount).toBe(2);
    s = run([{ type: "answer", id: "c", data: answer() }], s);
    expect(s.clarifyCount).toBe(0);
  });

  it("treats a too-short press as a notice, not an error", () => {
    const s = run([{ type: "recordStart" }, { type: "fail", code: "tooShort" }]);
    expect(s.phase).toBe("idle");
    expect(s.notice).toBe("tooShort");
    expect(s.errorCode).toBe("");
  });

  it("returns quietly to idle when the farmer cancels", () => {
    const s = run([{ type: "submit" }, { type: "fail", code: "cancelled" }]);
    expect(s).toMatchObject({ phase: "idle", errorCode: "", pending: null });
  });

  it("keeps the conversation when a request fails", () => {
    const s = run([
      { type: "answer", id: "t1", data: answer() },
      { type: "submit" },
      { type: "fail", code: "network" },
    ]);
    expect(s.phase).toBe("error");
    expect(s.errorCode).toBe("network");
    expect(s.turns).toHaveLength(1);
    expect(run([{ type: "dismissError" }], s)).toMatchObject({ phase: "idle", errorCode: "" });
  });

  it("starts a new topic by clearing the thread", () => {
    const s = run([{ type: "answer", id: "t1", data: answer() }, { type: "newTopic" }]);
    expect(s.turns).toEqual([]);
    expect(s.clarifyCount).toBe(0);
  });
});

describe("historyFor", () => {
  it("sends answered exchanges, newest last, at most 6 entries", () => {
    const turns = ["1", "2", "3", "4"].map((n) => ({
      id: n, question: `q${n}`, answer: `a${n}`, turnType: "answer", recordHistory: true,
    }));
    const h = historyFor(turns);
    expect(h).toHaveLength(6);
    expect(h[0]).toEqual({ role: "user", text: "q2" });
    expect(h[5]).toEqual({ role: "assistant", text: "a4" });
  });

  it("leaves out unreliable-audio turns and turns the server excluded", () => {
    const turns = [
      { question: "..", answer: "फिर से बोलिए", turnType: "clarify", clarifyReason: "low_confidence", recordHistory: true },
      { question: "x", answer: "y", turnType: "answer", recordHistory: false },
      { question: "q", answer: "a", turnType: "clarify", clarifyReason: "ambiguous", recordHistory: true },
    ];
    expect(historyFor(turns)).toEqual([
      { role: "user", text: "q" },
      { role: "assistant", text: "a" },
    ]);
  });
});
