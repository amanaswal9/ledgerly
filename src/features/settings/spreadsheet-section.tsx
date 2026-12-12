import { Link } from "react-router-dom";
import { SettingsSection } from "./settings-section";

// Points to the CSV tools, which sit next to the records they work on.
export function SpreadsheetSection() {
  return (
    <SettingsSection
      title="Import and export"
      description="Move records to or from a spreadsheet as CSV files. Unlike a backup, a CSV file is not encrypted, so anyone who opens it can read it."
    >
      <ul className="flex flex-col gap-2 text-sm">
        <li>
          <Link to="/transactions" className="font-medium text-accent underline">
            Transactions
          </Link>{" "}
          imports and exports income, spending and transfers.
        </li>
        <li>
          <Link to="/investments" className="font-medium text-accent underline">
            Investments
          </Link>{" "}
          imports and exports purchases and sales.
        </li>
      </ul>
    </SettingsSection>
  );
}
