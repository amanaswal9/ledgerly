//! Calendar arithmetic: recurring schedules and budget periods.

use chrono::{Datelike, Days, Local, Months, NaiveDate};

use crate::error::{AppError, AppResult};

pub const DATE_FORMAT: &str = "%Y-%m-%d";

/// Parses a `YYYY-MM-DD` date coming from the interface.
pub fn parse(text: &str) -> AppResult<NaiveDate> {
    NaiveDate::parse_from_str(text, DATE_FORMAT)
        .map_err(|_| AppError::invalid(format!("\"{text}\" is not a valid date.")))
}

pub fn format(date: NaiveDate) -> String {
    date.format(DATE_FORMAT).to_string()
}

/// Today according to the device clock and time zone.
pub fn today() -> NaiveDate {
    Local::now().date_naive()
}

/// How often a recurring rule repeats.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Frequency {
    Daily,
    Weekly,
    Biweekly,
    Monthly,
    Quarterly,
    HalfYearly,
    Annually,
    /// Every `interval` days, for schedules like "every 45 days".
    CustomDays,
}

impl Frequency {
    pub fn from_code(code: &str) -> AppResult<Self> {
        Ok(match code {
            "daily" => Self::Daily,
            "weekly" => Self::Weekly,
            "biweekly" => Self::Biweekly,
            "monthly" => Self::Monthly,
            "quarterly" => Self::Quarterly,
            "half_yearly" => Self::HalfYearly,
            "annually" => Self::Annually,
            "custom_days" => Self::CustomDays,
            other => return Err(AppError::invalid(format!("Unknown frequency \"{other}\"."))),
        })
    }
}

/// The length of one step, in days or in months.
enum Step {
    Days(u64),
    Months(u32),
}

fn step(frequency: Frequency, interval: u32) -> Step {
    match frequency {
        Frequency::Daily | Frequency::CustomDays => Step::Days(u64::from(interval)),
        Frequency::Weekly => Step::Days(7 * u64::from(interval)),
        Frequency::Biweekly => Step::Days(14 * u64::from(interval)),
        Frequency::Monthly => Step::Months(interval),
        Frequency::Quarterly => Step::Months(3 * interval),
        Frequency::HalfYearly => Step::Months(6 * interval),
        Frequency::Annually => Step::Months(12 * interval),
    }
}

/// The date of occurrence number `n`, counting the start date as zero.
///
/// Month based schedules are always measured from the start date, never from
/// the previous occurrence. A rule that starts on 31 January therefore falls
/// on 28 February and then back on 31 March, instead of sliding to the 28th
/// for good.
pub fn occurrence(
    start: NaiveDate,
    frequency: Frequency,
    interval: u32,
    n: u32,
) -> Option<NaiveDate> {
    match step(frequency, interval.max(1)) {
        Step::Days(days) => start.checked_add_days(Days::new(days.checked_mul(u64::from(n))?)),
        Step::Months(months) => start.checked_add_months(Months::new(months.checked_mul(n)?)),
    }
}

/// Every occurrence that falls within `from..=to`, capped at `limit` dates.
pub fn occurrences_between(
    start: NaiveDate,
    frequency: Frequency,
    interval: u32,
    from: NaiveDate,
    to: NaiveDate,
    limit: usize,
) -> Vec<NaiveDate> {
    let mut dates = Vec::new();
    // Skip straight to the first candidate for day based schedules. Month
    // based ones are short enough to walk from the beginning.
    let mut n = match step(frequency, interval.max(1)) {
        Step::Days(days) if from > start => {
            let gap = (from - start).num_days() as u64;
            gap.div_ceil(days) as u32
        }
        _ => 0,
    };

    while dates.len() < limit {
        let Some(date) = occurrence(start, frequency, interval, n) else {
            break;
        };
        if date > to {
            break;
        }
        if date >= from {
            dates.push(date);
        }
        n += 1;
    }
    dates
}

/// First and last day of the month containing `date`.
pub fn month_bounds(date: NaiveDate) -> (NaiveDate, NaiveDate) {
    let first = date.with_day(1).expect("day one exists in every month");
    let last = first + Months::new(1) - Days::new(1);
    (first, last)
}

/// Monday and Sunday of the week containing `date`.
pub fn week_bounds(date: NaiveDate) -> (NaiveDate, NaiveDate) {
    let monday = date - Days::new(u64::from(date.weekday().num_days_from_monday()));
    (monday, monday + Days::new(6))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(text: &str) -> NaiveDate {
        parse(text).unwrap()
    }

    #[test]
    fn monthly_rule_on_the_31st_returns_to_the_31st() {
        let start = d("2026-01-31");
        let dates: Vec<_> = (0..4)
            .map(|n| occurrence(start, Frequency::Monthly, 1, n).unwrap())
            .collect();
        assert_eq!(
            dates,
            [
                d("2026-01-31"),
                d("2026-02-28"),
                d("2026-03-31"),
                d("2026-04-30")
            ]
        );
    }

    #[test]
    fn leap_day_rule_lands_on_february_28_in_ordinary_years() {
        let start = d("2024-02-29");
        assert_eq!(
            occurrence(start, Frequency::Annually, 1, 1),
            Some(d("2025-02-28"))
        );
        assert_eq!(
            occurrence(start, Frequency::Annually, 1, 4),
            Some(d("2028-02-29"))
        );
    }

    #[test]
    fn biweekly_steps_fourteen_days() {
        let start = d("2026-03-02");
        assert_eq!(
            occurrence(start, Frequency::Biweekly, 1, 2),
            Some(d("2026-03-30"))
        );
    }

    #[test]
    fn window_only_returns_dates_inside_it() {
        let dates = occurrences_between(
            d("2026-01-05"),
            Frequency::Weekly,
            1,
            d("2026-02-01"),
            d("2026-02-28"),
            100,
        );
        assert_eq!(
            dates,
            [
                d("2026-02-02"),
                d("2026-02-09"),
                d("2026-02-16"),
                d("2026-02-23")
            ]
        );
    }

    #[test]
    fn custom_interval_counts_days() {
        let dates = occurrences_between(
            d("2026-01-01"),
            Frequency::CustomDays,
            45,
            d("2026-01-01"),
            d("2026-06-30"),
            100,
        );
        assert_eq!(
            dates,
            [
                d("2026-01-01"),
                d("2026-02-15"),
                d("2026-04-01"),
                d("2026-05-16"),
                d("2026-06-30")
            ]
        );
    }

    #[test]
    fn limit_stops_runaway_schedules() {
        let dates = occurrences_between(
            d("2000-01-01"),
            Frequency::Daily,
            1,
            d("2000-01-01"),
            d("2099-12-31"),
            10,
        );
        assert_eq!(dates.len(), 10);
    }

    #[test]
    fn period_bounds() {
        assert_eq!(
            month_bounds(d("2024-02-10")),
            (d("2024-02-01"), d("2024-02-29"))
        );
        assert_eq!(
            week_bounds(d("2026-12-03")),
            (d("2026-11-30"), d("2026-12-06"))
        );
    }

    #[test]
    fn bad_dates_are_rejected() {
        assert!(parse("2026-02-30").is_err());
        assert!(parse("03/12/2026").is_err());
    }
}
