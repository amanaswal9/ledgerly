//! Ledgerly's backend.
//!
//! Everything runs on the device. This crate opens no sockets, starts no
//! servers and has no HTTP client among its dependencies.

pub mod db;
pub mod domain;
pub mod error;
pub mod security;
pub mod services;
pub mod state;

use std::path::Path;

use tauri::Manager;

use services::{
    accounts, backup, budgets, categories, goals, investments, recurring, reports, settings,
    transactions, vault,
};
use state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // The per-user data folder the operating system assigns to the app.
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            keep_private(&dir)?;
            app.manage(AppState::new(dir)?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            vault::vault_status,
            vault::vault_create,
            vault::vault_unlock,
            vault::vault_lock,
            vault::vault_set_passphrase,
            settings::settings_all,
            settings::setting_set,
            accounts::accounts_list,
            accounts::account_save,
            accounts::account_set_archived,
            accounts::account_delete,
            categories::categories_list,
            categories::category_save,
            categories::category_set_archived,
            transactions::transactions_list,
            transactions::transaction_save,
            transactions::transactions_import,
            transactions::transactions_delete,
            transactions::transactions_set_category,
            transactions::transactions_export_csv,
            budgets::budgets_list,
            budgets::budget_history,
            budgets::budget_save,
            budgets::budget_delete,
            goals::goals_list,
            goals::goal_save,
            goals::goal_contribute,
            goals::goal_contributions,
            goals::goal_contribution_delete,
            goals::goal_set_archived,
            goals::goal_delete,
            recurring::recurring_list,
            recurring::recurring_upcoming,
            recurring::recurring_save,
            recurring::recurring_post,
            recurring::recurring_skip,
            recurring::recurring_set_status,
            recurring::recurring_delete,
            investments::assets_list,
            investments::asset_save,
            investments::asset_set_archived,
            investments::asset_delete,
            investments::asset_trades,
            investments::asset_trade_save,
            investments::asset_trade_delete,
            investments::asset_valuations,
            investments::asset_valuation_save,
            reports::report_cash_flow,
            reports::report_monthly,
            reports::report_by_category,
            reports::report_net_worth,
            reports::report_balance_history,
            backup::backup_export,
            backup::backup_restore,
            backup::database_info,
            services::attachments::attachments_list,
            services::attachments::attachment_add,
            services::attachments::attachment_content,
            services::attachments::attachment_save_copy,
            services::attachments::attachment_delete,
            services::budget_templates::budget_templates_list,
            services::budget_templates::budget_template_save,
            services::budget_templates::budget_template_apply,
            services::budget_templates::budget_template_delete,
            services::portfolio::portfolio_history,
            services::portfolio::asset_trades_export_csv,
            services::portfolio::asset_trades_import,
            reports::report_yearly,
            reports::report_net_worth_history,
        ])
        .run(tauri::generate_context!())
        .expect("Ledgerly could not start");
}

/// Closes the data folder to other users of the same computer. Linux and macOS
/// would otherwise let them read it. Windows already keeps app data private to
/// each user.
fn keep_private(dir: &Path) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
    }
    #[cfg(not(unix))]
    let _ = dir;
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn other_users_cannot_open_the_data_folder() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
        super::keep_private(dir.path()).unwrap();
        let mode = std::fs::metadata(dir.path()).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o700);
    }
}
