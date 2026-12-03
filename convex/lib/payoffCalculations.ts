import type { Doc, Id } from "../_generated/dataModel";
import { formatUsDayNumber, parseUsDayNumber } from "./dates";
import { getCurrentPrincipalOut } from "./loanCalculations";
import {
  isCombinedInterestChargeType,
  PERCENTAGE_DIVISOR,
  roundCents,
} from "./financialRules";
import {
  FUNDING_LEDGER_ERROR,
  getFundingLedgerStatus,
} from "./fundingLedger";

const DAY_COUNT_BASIS = 360;

type PayoffLoan = Pick<
  Doc<"loans">,
  "loanAmount" | "drawFundsTotal" | "drawFundsUsed" | "interestRate" | "closeDate"
>;
type PayoffDraw = Pick<
  Doc<"drawRequests">,
  "amountRequested" | "status" | "wireDate"
>;
type PayoffPayment = Pick<
  Doc<"loanPayments">,
  "amount" | "paymentDate" | "dueDate" | "status" | "chargeId"
>;
type PayoffCharge = Pick<
  Doc<"loanCharges">,
  | "amount"
  | "principalBasis"
  | "interestRate"
  | "periodStart"
  | "periodEnd"
  | "dueDate"
  | "status"
  | "type"
> & { _id?: Id<"loanCharges"> };

export type DatedPayoff = {
  principal: number;
  interestBilledThrough: string | null;
  billedInterestDue: number;
  unbilledInterest: number;
  interestCredits: number;
  unpaidInterest: number;
  totalPayoff: number;
  perDiemInterest: number;
};

type ChargeGroup = { charges: PayoffCharge[]; paid: number };

function requireDay(value: string | undefined, label: string) {
  const day = value ? parseUsDayNumber(value) : null;
  if (day === null) throw new Error(`${label} is invalid`);
  return day;
}

function dailyInterest(principal: number, annualRate: number) {
  return (principal * annualRate) / PERCENTAGE_DIVISOR / DAY_COUNT_BASIS;
}

/**
 * Interest a charge has earned by the good-through date. A period still in
 * progress earns the same per diem as unbilled days, so a payoff does not
 * change when the charge for the current month is generated.
 */
function getEarnedChargeAmount(charge: PayoffCharge, goodThrough: number) {
  const start = requireDay(charge.periodStart, "Charge period start");
  const end = requireDay(charge.periodEnd, "Charge period end");
  if (end <= goodThrough) return charge.amount;
  if (start > goodThrough) return 0;
  return Math.min(
    charge.amount,
    dailyInterest(charge.principalBasis, charge.interestRate) *
      (goodThrough - start + 1)
  );
}

/**
 * Groups charges the way payment reminders do (same-day monthly interest and
 * draw proration share payments) and assigns each counted payment to one
 * group. Payments that match no charge are returned as unapplied.
 */
function groupChargesWithPayments(
  charges: PayoffCharge[],
  payments: PayoffPayment[]
) {
  const groups = new Map<string, ChargeGroup>();
  const keyByChargeId = new Map<string, string>();
  const keyByDueDate = new Map<string, string>();

  charges.forEach((charge, index) => {
    const combined = isCombinedInterestChargeType(charge.type);
    const key = combined
      ? `interest:${charge.dueDate}`
      : `charge:${charge._id ?? index}`;
    const group = groups.get(key) ?? { charges: [], paid: 0 };
    group.charges.push(charge);
    groups.set(key, group);
    if (charge._id) keyByChargeId.set(charge._id, key);
    if (combined || !keyByDueDate.has(charge.dueDate)) {
      keyByDueDate.set(charge.dueDate, key);
    }
  });

  let unapplied = 0;
  for (const payment of payments) {
    if (payment.status === "missed") continue;
    const key = payment.chargeId
      ? keyByChargeId.get(payment.chargeId)
      : keyByDueDate.get(payment.dueDate);
    const group = key ? groups.get(key) : undefined;
    if (group) group.paid += payment.amount;
    else unapplied += payment.amount;
  }

  return { groups: [...groups.values()], unapplied };
}

/**
 * A group with no scheduled charge is settled: paid and waived periods owe
 * nothing and leave no credit behind. Otherwise its earned, unwaived interest
 * less its payments is owed, so a waiver forgives only the unpaid balance.
 */
function getGroupBalance(group: ChargeGroup, goodThrough: number) {
  if (!group.charges.some((charge) => charge.status === "scheduled")) return 0;
  const earned = group.charges
    .filter((charge) => charge.status !== "waived")
    .reduce(
      (sum, charge) => sum + getEarnedChargeAmount(charge, goodThrough),
      0
    );
  return Math.max(0, roundCents(earned - group.paid));
}

/**
 * Calculates a dated payoff from the charge ledger. Billed interest periods
 * owe their unpaid balances; each day after the last billed period through
 * the good-through date accrues principal × rate ÷ 360, with later draws
 * accruing from their wire dates. Credit from past periods is not carried
 * forward against new interest.
 */
export function calculateDatedPayoff(args: {
  loan: PayoffLoan;
  draws: PayoffDraw[];
  payments: PayoffPayment[];
  charges: PayoffCharge[];
  goodThroughDate: string;
}): DatedPayoff {
  const closeDay = requireDay(args.loan.closeDate, "Close date");
  const goodThrough = requireDay(args.goodThroughDate, "Good-through date");
  if (goodThrough < closeDay) {
    throw new Error("Good-through date cannot be before the close date");
  }

  const ledgerStatus = getFundingLedgerStatus({
    savedDrawFundsUsed: args.loan.drawFundsUsed,
    draws: args.draws,
  });
  if (!ledgerStatus.isReconciled) {
    throw new Error(FUNDING_LEDGER_ERROR);
  }

  const fundedDraws = args.draws
    .filter((draw) => draw.status === "approved")
    .map((draw) => ({
      amount: draw.amountRequested,
      day: requireDay(draw.wireDate, "Approved draw wire date"),
    }))
    .sort((a, b) => a.day - b.day);
  if (fundedDraws.some((draw) => draw.day < closeDay)) {
    throw new Error("Approved draw wire date cannot be before the close date");
  }

  const initialPrincipal = getCurrentPrincipalOut({
    loanAmount: args.loan.loanAmount,
    drawFundsTotal: args.loan.drawFundsTotal,
    drawFundsUsed: 0,
  });
  const principalOn = (day: number) =>
    roundCents(
      fundedDraws
        .filter((draw) => draw.day <= day)
        .reduce((sum, draw) => sum + draw.amount, initialPrincipal)
    );

  const billedThrough = args.charges.reduce(
    (latest, charge) =>
      Math.max(latest, requireDay(charge.periodEnd, "Charge period end")),
    closeDay - 1
  );

  let unbilledInterest = 0;
  let segmentStart = billedThrough + 1;
  let segmentPrincipal = principalOn(segmentStart);
  for (const draw of fundedDraws) {
    if (draw.day <= segmentStart) continue;
    if (draw.day > goodThrough) break;
    unbilledInterest +=
      dailyInterest(segmentPrincipal, args.loan.interestRate) *
      (draw.day - segmentStart);
    segmentPrincipal = roundCents(segmentPrincipal + draw.amount);
    segmentStart = draw.day;
  }
  unbilledInterest +=
    dailyInterest(segmentPrincipal, args.loan.interestRate) *
    Math.max(0, goodThrough - segmentStart + 1);

  const { groups, unapplied } = groupChargesWithPayments(
    args.charges,
    args.payments
  );
  const billedInterestDue = roundCents(
    groups.reduce((sum, group) => sum + getGroupBalance(group, goodThrough), 0)
  );
  const roundedUnbilledInterest = roundCents(unbilledInterest);
  const interestCredits = roundCents(unapplied);
  const unpaidInterest = Math.max(
    0,
    roundCents(billedInterestDue + roundedUnbilledInterest - interestCredits)
  );
  const principal = principalOn(goodThrough);

  return {
    principal,
    interestBilledThrough:
      args.charges.length > 0 ? formatUsDayNumber(billedThrough) : null,
    billedInterestDue,
    unbilledInterest: roundedUnbilledInterest,
    interestCredits,
    unpaidInterest,
    totalPayoff: roundCents(principal + unpaidInterest),
    perDiemInterest: roundCents(dailyInterest(principal, args.loan.interestRate)),
  };
}
