import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  keywordMatches,
  matchCommentAutomation,
  type CommentAutomationCandidate,
} from "./automation-matching.ts";

const candidate = (
  overrides: Partial<CommentAutomationCandidate> = {},
): CommentAutomationCandidate => ({
  id: "automation-1",
  mediaId: "media-1",
  keyword: "guide",
  matchType: "contains",
  priority: 1,
  ...overrides,
});

describe("keywordMatches", () => {
  test("exact match is case-insensitive and trims whitespace", () => {
    assert.equal(keywordMatches("  GUIDE ", "guide", "exact"), true);
    assert.equal(keywordMatches("send guide", "guide", "exact"), false);
  });

  test("contains match finds the keyword inside a comment", () => {
    assert.equal(keywordMatches("Please send the GUIDE please", "guide", "contains"), true);
    assert.equal(keywordMatches("hello there", "guide", "contains"), false);
  });

  test("empty keyword or comment never matches", () => {
    assert.equal(keywordMatches("guide", "", "contains"), false);
    assert.equal(keywordMatches("guide", "   ", "exact"), false);
    assert.equal(keywordMatches("", "guide", "contains"), false);
    assert.equal(keywordMatches("   ", "guide", "exact"), false);
  });
});

describe("matchCommentAutomation", () => {
  test("returns the first matching automation by priority", () => {
    const low = candidate({ id: "low", priority: 5 });
    const high = candidate({ id: "high", priority: 1 });
    const result = matchCommentAutomation({
      commentText: "guide please",
      mediaId: "media-1",
      automations: [low, high],
    });
    assert.equal(result?.id, "high");
  });

  test("skips automations for a different media", () => {
    const result = matchCommentAutomation({
      commentText: "guide",
      mediaId: "media-1",
      automations: [candidate({ mediaId: "media-2" })],
    });
    assert.equal(result, null);
  });

  test("returns null when nothing matches", () => {
    const result = matchCommentAutomation({
      commentText: "nice post",
      mediaId: "media-1",
      automations: [candidate()],
    });
    assert.equal(result, null);
    assert.equal(
      matchCommentAutomation({ commentText: "guide", mediaId: "media-1", automations: [] }),
      null,
    );
  });
});
