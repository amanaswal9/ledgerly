// A small CSV reader, enough for bank statements and for Ledgerly's own
// exports. It follows RFC 4180: fields may be wrapped in double quotes, a
// quote inside a quoted field is written twice, and quoted fields may contain
// commas and line breaks.

// Splits CSV text into rows of fields. Blank lines are dropped.
export function parseCsv(text: string, delimiter = ","): string[][] {
  // Spreadsheet programs often put a byte order mark at the start of the file.
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    if (row.some((value) => value.trim() !== "")) {
      rows.push(row);
    }
    row = [];
  };

  for (let index = 0; index < source.length; index++) {
    const char = source[index];

    if (quoted) {
      if (char !== '"') {
        field += char;
      } else if (source[index + 1] === '"') {
        // Two quotes in a row stand for one literal quote.
        field += '"';
        index++;
      } else {
        quoted = false;
      }
      continue;
    }

    if (char === '"' && field === "") {
      quoted = true;
    } else if (char === delimiter) {
      endField();
    } else if (char === "\n") {
      endRow();
    } else if (char === "\r") {
      // Windows line endings: the line feed that follows ends the row.
      if (source[index + 1] !== "\n") {
        endRow();
      }
    } else {
      field += char;
    }
  }

  // The last line may not end with a line break.
  if (field !== "" || row.length > 0) {
    endRow();
  }
  return rows;
}

// Guesses the delimiter from the header line: comma, semicolon or tab.
export function detectDelimiter(text: string): string {
  const header = text.split(/\r?\n/, 1)[0] ?? "";
  const count = (delimiter: string) => header.split(delimiter).length - 1;
  return [",", ";", "\t"].reduce((best, candidate) => (count(candidate) > count(best) ? candidate : best));
}
