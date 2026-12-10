/**
 * Colours that are Trello content, not hub chrome: board accents people pick, the default board-tile art, and the
 * file-type marks on attachments. Kept out of the brand guard on purpose (migration 11); chrome uses brand tokens.
 */

/** Accent swatches in the New board dialog. */
export const BOARD_ACCENTS = [
  { value: "#FF5E1A", label: "Orange" },
  { value: "#38B368", label: "Green" },
  { value: "#5B7185", label: "Slate" },
  { value: "#7F7B72", label: "Warm gray" },
  { value: "#2A2A2A", label: "Ink" },
] as const;

/** Home-view board tile art: the board's accent blended to orange, or the sunset stops when it has none. */
export function boardTileArt(accent: string) {
  const stops = accent && accent.startsWith("#") ? `${accent}, #FF5E1A` : `#FFB347, #FF5E1A, #E03C1A`;
  return `linear-gradient(135deg, ${stops})`;
}

/** Colour of an attachment's file-type mark. */
export function attachmentColor(mime: string) {
  if (mime === "link") return "#5B7185";
  if (mime.includes("image") || mime === "png" || mime === "jpg") return "#B9A2FF";
  if (mime === "pdf") return "#F87168";
  if (mime === "figma") return "#FF5E1A";
  if (mime === "video") return "#5CD5FF";
  if (mime === "doc") return "#579DFF";
  if (mime === "sheet") return "#33CF2D";
  return "#8A7A70";
}
