import {
  MONTHS_PER_YEAR,
  PAYMENT_MATCH_TOLERANCE,
} from "./financialRules";
import type { AppConfiguration } from "./appConfiguration";

export type CalculationGuideSectionId =
  | "principal"
  | "interest"
  | "payments"
  | "payoff"
  | "reporting"
  | "comps";

interface GuideDefault {
  label: string;
  value: string;
  detail: string;
}

interface GuideRule {
  name: string;
  formula: string;
  detail: string;
}

interface GuideSection {
  id: CalculationGuideSectionId;
  title: string;
  description: string;
  rules: GuideRule[];
}

function formatOrdinal(value: number) {
  const remainder100 = value % 100;
  if (remainder100 >= 11 && remainder100 <= 13) return `${value}th`;
  if (value % 10 === 1) return `${value}st`;
  if (value % 10 === 2) return `${value}nd`;
  if (value % 10 === 3) return `${value}rd`;
  return `${value}th`;
}

export function getCalculationGuide(configuration: AppConfiguration) {
  const { loanDefaults, operations, comparables } = configuration;
  const defaults: GuideDefault[] = [
    {
      label: "Default interest rate",
      value: `${loanDefaults.annualInterestRate}%`,
      detail: "Used for new loans. Existing loans keep their saved interest rate.",
    },
    {
      label: "Origination points",
      value: `${loanDefaults.originationPointsPercentage}%`,
      detail: `${loanDefaults.originationPointsPercentage} points equals ${loanDefaults.originationPointsPercentage}% of the total loan amount. Used for new loans. Admins can set a different percentage on each loan.`,
    },
    {
      label: "Default payment day",
      value: `${formatOrdinal(loanDefaults.paymentDueDay)} of the month`,
      detail: "A loan’s saved payment day takes priority. Short months use the last day.",
    },
    {
      label: "Standard loan term",
      value: `${loanDefaults.loanTermMonths} months`,
      detail: "New loans use this term. New loan forms suggest this maturity date, which can be adjusted.",
    },
  ];

  const sections: GuideSection[] = [
    {
      id: "principal",
      title: "Loan amounts & fees",
      description: "How loan balances, draw availability, points, and maturity dates are calculated.",
      rules: [
        {
          name: "Suggested loan amount",
          formula: "Purchase price + rehab budget",
          detail: "New loan and application forms fill this amount automatically. It can be adjusted before submission.",
        },
        {
          name: "Principal outstanding",
          formula: "Total loan amount − construction holdback + funded draws",
          detail: "The amount is rounded to cents and cannot be less than $0 or more than the total loan amount.",
        },
        {
          name: "Draw funds available",
          formula: "Construction holdback − funded draws − pending draw requests",
          detail: "Pending and under-review requests temporarily reduce the amount available for another draw.",
        },
        {
          name: "Origination points",
          formula: "Total loan amount × the loan’s points percentage",
          detail: `New loans default to ${loanDefaults.originationPointsPercentage}%. Swift Capital recalculates points when the total loan amount or points percentage changes.`,
        },
        {
          name: "Suggested maturity date",
          formula: `Closing date + ${loanDefaults.loanTermMonths} calendar months`,
          detail: "If that date does not exist in the maturity month, the last day of the month is used.",
        },
        {
          name: "Rounding",
          formula: "Dollar amounts are rounded to the nearest cent",
          detail: "This applies to interest, daily rates, charges, points, payoff estimates, and payment balances.",
        },
      ],
    },
    {
      id: "interest",
      title: "Interest & due dates",
      description: "How monthly interest, daily interest, closing interest, and draw adjustments are prepared.",
      rules: [
        {
          name: "Monthly interest",
          formula: `Principal outstanding × annual interest rate ÷ 100 ÷ ${MONTHS_PER_YEAR}`,
          detail: "Uses the interest rate saved on the loan and rounds the monthly amount to cents.",
        },
        {
          name: "Monthly payment due",
          formula: "Monthly interest for monthly-pay loans; $0 for balloon loans",
          detail: "Balloon-loan interest is due at payoff rather than through monthly interest payments.",
        },
        {
          name: "Daily interest (per diem)",
          formula: "Rounded monthly interest ÷ number of days in that month",
          detail: "The daily amount is rounded to cents before it is multiplied by the number of chargeable days.",
        },
        {
          name: "Interest collected at closing",
          formula: "Daily interest × closing date through month-end, including both dates",
          detail: "This charge is due on the closing date and is shown as paid because it is collected at closing.",
        },
        {
          name: "Full-month interest payment",
          formula: `Principal outstanding on the first day of the month × annual rate ÷ 100 ÷ ${MONTHS_PER_YEAR}`,
          detail: "A draw funded on or after the first day is excluded from that opening balance and handled as a separate draw adjustment.",
        },
        {
          name: "First full monthly payment",
          formula: "Covers the first full calendar month after closing and is due the following month",
          detail: "Uses the payment day saved on the loan and moves to month-end when a short month does not contain that day.",
        },
        {
          name: "Draw interest adjustment",
          formula: "Draw daily interest × funding date through month-end, including both dates",
          detail: "The adjustment is due with the next monthly payment on the loan’s saved payment day.",
        },
        {
          name: "When upcoming charges appear",
          formula: `Regular monthly charges are prepared when their due date is within ${operations.interestChargeWindowDays} days`,
          detail: "Swift Capital checks active loans daily. Draw interest adjustments are created when the draw is approved.",
        },
      ],
    },
    {
      id: "payments",
      title: "Applying payments & reminders",
      description: "How one received payment is applied to monthly interest and draw adjustments.",
      rules: [
        {
          name: "One payment for the same due date",
          formula: "Monthly interest + all draw adjustments due on the same date",
          detail: "Admins collect one payment while each charge remains a separate line item in the loan history.",
        },
        {
          name: "Amount remaining",
          formula: "Charges due − payments applied to those charges",
          detail: "Missed payments count as $0. A payment assigned to another charge is not included.",
        },
        {
          name: "When charges are marked paid",
          formula: `A remaining difference of $${PAYMENT_MATCH_TOLERANCE.toFixed(2)} or less is treated as paid`,
          detail: "A complete combined payment marks every monthly-interest and draw-adjustment charge for that due date as paid.",
        },
        {
          name: "Payment applied to one charge",
          formula: "A payment assigned to one charge can satisfy that charge by itself",
          detail: "This supports partial payments while the other charges for the same due date remain open.",
        },
        {
          name: "Paid and waived charge history",
          formula: "Loan and draw recalculation updates open charge amounts only",
          detail: "Later loan or draw edits do not change the amount recorded on a paid or waived charge.",
        },
        {
          name: "Payment reminders",
          formula: `Begin ${operations.paymentReminderWindowDays} days before the due date and remain while a balance is open`,
          detail: "Admin and borrower reminders show the same combined amount still due, including past-due balances.",
        },
        {
          name: "Deleted charges and reminders",
          formula: "Deleting a charge waives its unpaid balance; a reason is required",
          detail: "Recorded payments stay in history. Estimated monthly-payment reminders have no charge, so deleting one only hides the reminder. Both can be restored from the loan page.",
        },
        {
          name: "Suggested payment status",
          formula: "Late after the due date; on time on or before the due date",
          detail: "Admins can still record a payment as on time, late, partial, or missed.",
        },
      ],
    },
    {
      id: "payoff",
      title: "Dated payoff statements",
      description: "How the formal payoff amount and downloadable statement are calculated for a selected good-through date.",
      rules: [
        {
          name: "Billed interest",
          formula: "Each billed interest period's charges − payments applied to them",
          detail: "Paid and waived periods owe $0. Same-day monthly interest and draw adjustments share payments, matching payment reminders, and a waiver forgives only what is still unpaid. Overpayments in past periods are not carried forward.",
        },
        {
          name: "Billed period still in progress",
          formula: "Charge principal × annual rate ÷ 100 ÷ 360 × days from period start through the good-through date",
          detail: "Counts both dates and never exceeds the charge amount. Applies when the good-through date falls inside a billed period that has not been paid or waived.",
        },
        {
          name: "Interest after the last billed period",
          formula: "Principal outstanding × annual rate ÷ 100 ÷ 360 × days after the last billed period end through the good-through date",
          detail: "Uses actual calendar days and includes the good-through date. Each funded draw accrues from its wire date. A loan with no interest charges accrues from the closing date.",
        },
        {
          name: "Payoff amount",
          formula: "Principal outstanding + billed interest + interest after the last billed period − payments not applied to a charge",
          detail: "Unpaid interest cannot fall below $0. Missed payments are excluded. The final payoff is rounded to cents.",
        },
        {
          name: "Per diem after the good-through date",
          formula: "Principal outstanding × annual rate ÷ 100 ÷ 360",
          detail: "The statement shows the rounded daily interest to add after its good-through date.",
        },
      ],
    },
    {
      id: "reporting",
      title: "Dashboard & investor reporting",
      description: "How monthly cash flow, closed-loan revenue, and investor estimates are summarized.",
      rules: [
        {
          name: "Loans included in monthly cash flow",
          formula: "Funded and sent-to-title loans, plus closed loans whose maturity date has not passed",
          detail: "Loans with returned funds are excluded. Closed loans without a valid maturity date are also excluded.",
        },
        {
          name: "Monthly cash flow",
          formula: `Sum of each included loan’s principal × its saved annual rate ÷ 100 ÷ ${MONTHS_PER_YEAR}`,
          detail: "Each loan uses its own saved interest rate, not the default rate for new loans.",
        },
        {
          name: "Weighted average loan rate",
          formula: "Sum of principal × rate ÷ total principal outstanding",
          detail: "Larger outstanding loan balances have a proportionally larger effect on the displayed rate.",
        },
        {
          name: "Closed-loan revenue",
          formula: "Origination points + total interest recorded on closed loans",
          detail: "Uses the total interest value saved when the loan is closed.",
        },
        {
          name: "Investor weighted average rate",
          formula: "Sum of investment amount × rate ÷ total invested",
          detail: "Larger investments have a proportionally larger effect on the portfolio rate.",
        },
        {
          name: "Investor monthly payment",
          formula: `Investment amount × annual rate ÷ 100 ÷ ${MONTHS_PER_YEAR}, paid on the first payment date’s day of each month`,
          detail: "In shorter months, a payment day of 29–31 moves to the month’s last day.",
        },
        {
          name: "Investor first payment",
          formula: "Monthly payment × (whole months + leftover days ÷ 30) from inception to the first payment date",
          detail: "A first payment exactly one month after inception is one monthly payment.",
        },
        {
          name: "Investor interest earned",
          formula: "Scheduled payments due through today + the current period’s interest × days elapsed ÷ days in the period",
          detail: "Recorded payments and payments received before tracking cover the oldest scheduled payment first. Anything still owed after its due date is past due.",
        },
      ],
    },
    {
      id: "comps",
      title: "Comparable property ranking",
      description: "How Swift Capital ranks its own loans to find the most relevant property comparisons.",
      rules: [
        {
          name: "Loans eligible for comparison",
          formula: "Closed, funded, and sent-to-title loans with an address and purchase price",
          detail: "The loan being reviewed is excluded from its own comparison list.",
        },
        {
          name: "Location",
          formula: `Same state +${comparables.sameState} points; same city +${comparables.sameCity} points`,
          detail: `A matching city and state contributes up to ${comparables.sameState + comparables.sameCity} points.`,
        },
        {
          name: "Property values",
          formula: `Purchase price: up to ${comparables.purchasePrice} points; after-repair value: up to ${comparables.afterRepairValue} points; rehab budget: up to ${comparables.rehabBudget} points`,
          detail: `Points decrease at ${comparables.similarityPenaltyMultiplier} times the percentage difference. A missing value earns 0 points for that category.`,
        },
        {
          name: "Loan status",
          formula: `Closed: +${comparables.statusClosed} points; funded: +${comparables.statusFunded} points; sent to title: +${comparables.statusSentToTitle} points`,
          detail: "Status points favor completed loans while keeping recently funded loans available for comparison.",
        },
        {
          name: "Recency",
          formula: `Starts at ${comparables.recencyMax} points and loses ${comparables.recencyPointsLostPerMonth} point per 30-day month`,
          detail: "Uses the closing date when available and the loan-created date otherwise. Recency cannot reduce the score below 0.",
        },
        {
          name: "Final ranking",
          formula: `Score is rounded and capped at ${comparables.maxScore}; the top ${comparables.maxResults} matches are shown`,
          detail: "Higher scores indicate a closer match to the loan being reviewed.",
        },
      ],
    },
  ];

  return { defaults, sections };
}
