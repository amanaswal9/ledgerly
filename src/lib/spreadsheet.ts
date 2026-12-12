// Undoes the guard Ledgerly puts on exported text.
//
// Spreadsheets run a cell that starts with =, +, - or @ as a formula, so the
// export writes such text with an apostrophe in front (see
// src-tauri/src/services/spreadsheet.rs). When the same file comes back in,
// that apostrophe is taken off so titles and notes match what was typed.
const GUARDED = /^'[=+\-@\t\r]/;

export function unguardCell(text: string): string {
  return GUARDED.test(text) ? text.slice(1) : text;
}
