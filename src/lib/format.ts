import { ConvexError } from "convex/values";

const MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: "Please sign in first.",
  FORBIDDEN: "You are not allowed to do that.",
  NOT_FOUND: "That item no longer exists.",
  INVALID_STATE: "That request has already been handled.",
  CANNOT_BORROW_OWN_TOOL: "You cannot borrow your own tool.",
  ALREADY_REQUESTED: "You already have a request for these dates.",
  DATES_UNAVAILABLE: "Those dates are already taken.",
  INVALID_DATE: "Please choose valid dates.",
  INVALID_RANGE: "The end date must be on or after the start date.",
  START_IN_PAST: "The start date cannot be in the past.",
  TOOL_HAS_ACTIVE_LOANS: "This tool has pending or active loans.",
  INVALID_NAME: "Name is required (max 80 characters).",
  INVALID_CATEGORY: "Category is required (max 40 characters).",
  INVALID_DESCRIPTION: "Description is required (max 1000 characters).",
};

/** Turns a thrown error into a short message that is safe to show. */
export function errorMessage(e: unknown): string {
  if (e instanceof ConvexError && typeof e.data === "string") {
    return MESSAGES[e.data] ?? "Something went wrong.";
  }
  return "Something went wrong.";
}

export function timeAgo(timestamp: number, now: number = Date.now()): string {
  const minutes = Math.floor((now - timestamp) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
